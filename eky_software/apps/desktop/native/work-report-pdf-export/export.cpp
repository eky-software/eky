#include "request.hpp"
#include <winternl.h>
#include <bcrypt.h>
#include <algorithm>
#include <cstddef>
#include <cstring>
#include <utility>

extern "C" NTSYSAPI NTSTATUS NTAPI NtSetInformationFile(HANDLE, PIO_STATUS_BLOCK, PVOID, ULONG, FILE_INFORMATION_CLASS);

namespace eky {
namespace {
constexpr ULONG dontReparse = 0x1000;
constexpr ULONG openReparse = 0x00200000;
constexpr ULONG synchronous = 0x20;
constexpr ULONG directory = 1;
constexpr ULONG nonDirectory = 0x40;
constexpr ULONG openExisting = 1;
constexpr ULONG createNew = 2;
constexpr NTSTATUS nameCollision = static_cast<NTSTATUS>(0xc0000035u);
constexpr ULONG dirAccess = FILE_TRAVERSE | FILE_READ_ATTRIBUTES | SYNCHRONIZE;
constexpr ULONG dirShare = FILE_SHARE_READ | FILE_SHARE_WRITE;
constexpr size_t maxPinnedHandles = 4096;

class Handle {
  HANDLE value_ = INVALID_HANDLE_VALUE;
public:
  explicit Handle(HANDLE h = INVALID_HANDLE_VALUE) noexcept : value_(h) {}
  Handle(const Handle&) = delete;
  Handle& operator=(const Handle&) = delete;
  Handle(Handle&& other) noexcept : value_(std::exchange(other.value_, INVALID_HANDLE_VALUE)) {}
  ~Handle() { close(); }
  HANDLE get() const { return value_; }
  bool close() noexcept {
    if (value_ == INVALID_HANDLE_VALUE) return true;
    return CloseHandle(std::exchange(value_, INVALID_HANDLE_VALUE)) != FALSE;
  }
};
void withinBudget(ULONGLONG start) {
  if (GetTickCount64() - start >= 30000) throw Outcome::failed;
}
void requirePlain(HANDLE handle, bool isDirectory) {
  FILE_ATTRIBUTE_TAG_INFO tag{};
  if (!GetFileInformationByHandleEx(handle, FileAttributeTagInfo, &tag, sizeof(tag)) ||
      (tag.FileAttributes & (FILE_ATTRIBUTE_DIRECTORY | FILE_ATTRIBUTE_REPARSE_POINT | FILE_ATTRIBUTE_DEVICE)) !=
          (isDirectory ? FILE_ATTRIBUTE_DIRECTORY : 0u)) throw Outcome::unsupportedDestination;
}
FILE_ID_INFO idOf(HANDLE handle) {
  FILE_ID_INFO id{};
  if (!GetFileInformationByHandleEx(handle, FileIdInfo, &id, sizeof(id))) throw Outcome::unsupportedDestination;
  return id;
}
bool sameId(const FILE_ID_INFO& a, const FILE_ID_INFO& b) {
  return a.VolumeSerialNumber == b.VolumeSerialNumber && std::memcmp(&a.FileId, &b.FileId, sizeof(a.FileId)) == 0;
}
Handle localVolume(wchar_t drive) {
  const wchar_t driveName[] = {drive, L':', 0};
  const wchar_t mount[] = {drive, L':', L'\\', 0};
  wchar_t device[512]{}, guid[128]{}, filesystem[32]{};
  if (!QueryDosDeviceW(driveName, device, ARRAYSIZE(device)) || GetDriveTypeW(mount) != DRIVE_FIXED ||
      !GetVolumeNameForVolumeMountPointW(mount, guid, ARRAYSIZE(guid))) throw Outcome::unsupportedDestination;
  const std::wstring mapped(device);
  const std::wstring prefix = L"\\Device\\HarddiskVolume";
  if (mapped.compare(0, prefix.size(), prefix) != 0 || mapped.size() == prefix.size() ||
      mapped.find_first_not_of(L"0123456789", prefix.size()) != std::wstring::npos) throw Outcome::unsupportedDestination;
  Handle root(CreateFileW(guid, dirAccess, dirShare, nullptr, OPEN_EXISTING,
                          FILE_FLAG_BACKUP_SEMANTICS | FILE_FLAG_OPEN_REPARSE_POINT, nullptr));
  requirePlain(root.get(), true);
  DWORD flags = 0;
  if (!GetVolumeInformationByHandleW(root.get(), nullptr, 0, nullptr, nullptr, &flags, filesystem, ARRAYSIZE(filesystem)) ||
      wcscmp(filesystem, L"NTFS") != 0 || !(flags & FILE_SUPPORTS_HARD_LINKS)) throw Outcome::unsupportedDestination;
  wchar_t actual[512]{};
  const DWORD n = GetFinalPathNameByHandleW(root.get(), actual, ARRAYSIZE(actual), VOLUME_NAME_NT);
  if (!n || n >= ARRAYSIZE(actual) || std::wstring(actual) != mapped + L"\\") throw Outcome::unsupportedDestination;
  return root;
}
Handle relative(HANDLE parent, const std::wstring& name, ULONG access, ULONG share, ULONG disposition, ULONG options) {
  UNICODE_STRING u{};
  u.Buffer = const_cast<PWSTR>(name.data());
  u.Length = static_cast<USHORT>(name.size() * sizeof(wchar_t));
  u.MaximumLength = u.Length;
  OBJECT_ATTRIBUTES a{};
  InitializeObjectAttributes(&a, &u, OBJ_CASE_INSENSITIVE | dontReparse, parent, nullptr);
  IO_STATUS_BLOCK io{};
  HANDLE result = INVALID_HANDLE_VALUE;
  const NTSTATUS status = NtCreateFile(&result, access, &a, &io, nullptr, FILE_ATTRIBUTE_NORMAL, share, disposition,
                                        options | openReparse | synchronous, nullptr, 0);
  if (status < 0) throw Outcome::unsupportedDestination;
  return Handle(result);
}
class Chain {
  std::vector<Handle> handles_;
public:
  Chain(const Path& path, size_t parts, ULONGLONG start, size_t& total) {
    if (parts + 1 > maxPinnedHandles - total) throw Outcome::unsupportedDestination;
    total += parts + 1;
    withinBudget(start);
    handles_.push_back(localVolume(path.drive));
    for (size_t i = 0; i < parts; ++i) {
      withinBudget(start);
      auto next = relative(handles_.back().get(), path.parts[i], dirAccess, dirShare, openExisting, directory);
      requirePlain(next.get(), true);
      handles_.push_back(std::move(next));
    }
  }
  HANDLE last() const { return handles_.back().get(); }
  // Resolving the selected directory as an intermediate component allows the
  // kernel to reject a newly applied reparse tag even on an initially empty folder.
  HANDLE stageAnchor() const { return handles_[handles_.size() > 1 ? handles_.size() - 2 : 0].get(); }
  std::wstring canonicalSelectedName(const std::wstring& supplied) const {
    // A DOS short name can alias a long component. Derive the final spelling
    // from the pinned directory and use only that spelling in the two-part open.
    const DWORD flags = FILE_NAME_NORMALIZED | VOLUME_NAME_GUID;
    const DWORD size = GetFinalPathNameByHandleW(last(), nullptr, 0, flags);
    if (!size || size > 32768) throw Outcome::unsupportedDestination;
    std::wstring path(size, L'\0');
    const DWORD count = GetFinalPathNameByHandleW(last(), path.data(), size, flags);
    if (!count || count >= size) throw Outcome::unsupportedDestination;
    path.resize(count);
    const auto index = path.rfind(L'\\');
    if (index == std::wstring::npos || index + 1 == path.size()) throw Outcome::unsupportedDestination;
    auto canonical = path.substr(index + 1);
    // Reject destinations expressed using a short alias of the final directory.
    // Ancestor aliases have already been resolved to no-delete directory handles.
    if (CompareStringOrdinal(canonical.c_str(), -1, supplied.c_str(), -1, TRUE) != CSTR_EQUAL) {
      throw Outcome::unsupportedDestination;
    }
    return canonical;
  }
  bool containsAny(const std::vector<FILE_ID_INFO>& forbidden) const {
    for (const auto& h : handles_) {
      auto id = idOf(h.get());
      if (std::any_of(forbidden.begin(), forbidden.end(), [&](const auto& entry) { return sameId(id, entry); })) return true;
    }
    return false;
  }
};
std::wstring stageName() {
  unsigned char random[16];
  if (BCryptGenRandom(nullptr, random, sizeof(random), BCRYPT_USE_SYSTEM_PREFERRED_RNG) < 0) throw Outcome::failed;
  const wchar_t digits[] = L"0123456789abcdef";
  std::wstring name = L".eky-";
  for (auto b : random) {
    name.push_back(digits[b >> 4]);
    name.push_back(digits[b & 15]);
  }
  return name + L".tmp";
}
// FileLinkInformation uses a basename relative to the source file's own
// directory when RootDirectory is null. The published name is never replaced.
NTSTATUS linkInSameDirectory(HANDLE file, const std::wstring& name) {
  struct Link {
    BOOLEAN replace;
    HANDLE root;
    ULONG length;
    WCHAR name[256];
  } link{};
  const auto bytes = static_cast<ULONG>(name.size() * sizeof(WCHAR));
  link.length = bytes;
  std::memcpy(link.name, name.data(), bytes);
  IO_STATUS_BLOCK io{};
  return NtSetInformationFile(file, &io, &link, static_cast<ULONG>(offsetof(Link, name)) + bytes,
                              static_cast<FILE_INFORMATION_CLASS>(11));
}
bool removeOwnedStage(Handle& file) noexcept {
  FILE_DISPOSITION_INFO disposition{TRUE};
  const bool marked = SetFileInformationByHandle(file.get(), FileDispositionInfo, &disposition, sizeof(disposition)) != FALSE;
  return file.close() && marked;
}
Outcome writeAndPublish(const Request& req, Handle& stage, HANDLE anchor,
                        const std::wstring& finalRelative, ULONGLONG started) {
  requirePlain(stage.get(), false);
  const auto stageId = idOf(stage.get());
  BY_HANDLE_FILE_INFORMATION previous{};
  if (!GetFileInformationByHandle(stage.get(), &previous) || previous.nNumberOfLinks != 1) return Outcome::failed;
  DWORD written = 0;
  withinBudget(started);
  if (!WriteFile(stage.get(), req.pdf.data(), static_cast<DWORD>(req.pdf.size()), &written, nullptr) ||
      written != req.pdf.size() || !FlushFileBuffers(stage.get())) throw Outcome::failed;
  withinBudget(started);
  const NTSTATUS status = linkInSameDirectory(stage.get(), req.destination.parts.back());
  if (status == nameCollision) return Outcome::exists;
  if (status < 0) return Outcome::unsupportedDestination;
  // A link exists from this point; failure to establish its identity is an
  // unknown result. The name can never be removed as a recovery action.
  try {
    auto final = relative(anchor, finalRelative, FILE_READ_ATTRIBUTES | SYNCHRONIZE,
                          FILE_SHARE_READ | FILE_SHARE_WRITE | FILE_SHARE_DELETE, openExisting, nonDirectory);
    requirePlain(final.get(), false);
    LARGE_INTEGER size{};
    BY_HANDLE_FILE_INFORMATION info{};
    if (!GetFileInformationByHandle(stage.get(), &info) || info.nNumberOfLinks != 2 ||
        !sameId(stageId, idOf(final.get())) || !GetFileSizeEx(stage.get(), &size) ||
        size.QuadPart != static_cast<LONGLONG>(req.pdf.size())) return Outcome::unknown;
    return Outcome::saved;
  } catch (...) { return Outcome::unknown; }
}
}
Outcome exportPdf(const Request& req, ULONGLONG started) {
  size_t total = 0;
  std::vector<Chain> protectedChains;
  std::vector<FILE_ID_INFO> protectedIds;
  for (const auto& path : req.protectedRoots) {
    protectedChains.emplace_back(path, path.parts.size(), started, total);
    protectedIds.push_back(idOf(protectedChains.back().last()));
  }
  const auto& path = req.destination;
  const size_t dirs = path.parts.size() - 1;
  Chain dest(path, dirs, started, total);
  if (dest.containsAny(protectedIds)) return Outcome::unsupportedDestination;
  const auto prefix = dirs ? dest.canonicalSelectedName(path.parts[dirs - 1]) + L"\\" : std::wstring();
  const auto finalRelative = prefix + path.parts.back();
  const auto temporary = prefix + stageName();
  withinBudget(started);
  auto stage = relative(dest.stageAnchor(), temporary, FILE_WRITE_DATA | FILE_READ_DATA | FILE_READ_ATTRIBUTES |
                        FILE_WRITE_ATTRIBUTES | DELETE | SYNCHRONIZE, FILE_SHARE_READ, createNew, nonDirectory);
  Outcome result = Outcome::failed;
  try { result = writeAndPublish(req, stage, dest.stageAnchor(), finalRelative, started); }
  catch (Outcome reason) { result = reason; }
  catch (...) { result = Outcome::unknown; }
  if (!removeOwnedStage(stage)) return result == Outcome::saved ? Outcome::savedCleanupPending : Outcome::unknown;
  return result;
}
}
