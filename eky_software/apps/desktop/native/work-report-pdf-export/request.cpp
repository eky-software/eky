#include "request.hpp"
#include <algorithm>
#include <cstring>

namespace eky {
namespace {
void require(bool condition) { if (!condition) throw Outcome::failed; }
void readExact(HANDLE pipe, void* buffer, DWORD size) {
  auto* next = static_cast<unsigned char*>(buffer);
  while (size > 0) {
    DWORD count = 0;
    require(ReadFile(pipe, next, size, &count, nullptr) && count > 0);
    next += count;
    size -= count;
  }
}
uint32_t readLength(HANDLE pipe, uint32_t maximum) {
  uint32_t size = 0; // This executable targets Windows x64 (little endian).
  readExact(pipe, &size, sizeof(size));
  require(size > 0 && size <= maximum);
  return size;
}
bool equalName(const std::wstring& a, const std::wstring& b) {
  return CompareStringOrdinal(a.c_str(), -1, b.c_str(), -1, TRUE) == CSTR_EQUAL;
}
bool legalPart(const std::wstring& part) {
  if (part.empty() || part.size() > 255 || part.back() == L'.' || part.back() == L' ' ||
      part.find_first_of(L"<>:\"/|?*") != std::wstring::npos) return false;
  auto stem = part.substr(0, part.find(L'.'));
  while (!stem.empty() && stem.back() == L' ') stem.pop_back();
  for (const auto* reserved : {L"CON", L"PRN", L"AUX", L"NUL", L"CONIN$", L"CONOUT$", L"CLOCK$"}) {
    if (equalName(stem, reserved)) return false;
  }
  if (stem.size() == 4 && (equalName(stem.substr(0, 3), L"COM") || equalName(stem.substr(0, 3), L"LPT"))) {
    if (std::wstring(L"0123456789\u00b9\u00b2\u00b3").find(stem[3]) != std::wstring::npos) return false;
  }
  return true;
}
Path readPath(HANDLE pipe, bool destination) {
  const auto length = readLength(pipe, 32767);
  std::string utf8(length, '\0');
  readExact(pipe, utf8.data(), length);
  const int count = MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, utf8.data(), length, nullptr, 0);
  require(count >= 3);
  std::wstring path(count, L'\0');
  require(MultiByteToWideChar(CP_UTF8, MB_ERR_INVALID_CHARS, utf8.data(), length, path.data(), count) == count);
  if (std::any_of(path.begin(), path.end(), [](wchar_t ch) { return ch < 32; }) ||
      !((path[0] >= L'A' && path[0] <= L'Z') || (path[0] >= L'a' && path[0] <= L'z')) ||
      path[1] != L':' || path[2] != L'\\') throw Outcome::unsupportedDestination;
  Path result{path[0], {}};
  for (size_t begin = 3; begin < path.size();) {
    const auto slash = path.find(L'\\', begin);
    const auto part = path.substr(begin, slash - begin);
    if (!legalPart(part) || slash == path.size() - 1) throw Outcome::unsupportedDestination;
    result.parts.push_back(part);
    if (slash == std::wstring::npos) break;
    begin = slash + 1;
  }
  if (destination && (result.parts.empty() || result.parts.back().size() <= 4 ||
      !equalName(result.parts.back().substr(result.parts.back().size() - 4), L".pdf"))) {
    throw Outcome::unsupportedDestination;
  }
  return result;
}
}
Request readRequest(HANDLE pipe) {
  require(GetFileType(pipe) == FILE_TYPE_PIPE);
  char magic[8]{};
  readExact(pipe, magic, sizeof(magic));
  require(std::memcmp(magic, "EKYPDF1\n", sizeof(magic)) == 0);
  const auto count = readLength(pipe, 256);
  Request request{readPath(pipe, true), {}, {}};
  for (uint32_t i = 0; i < count; ++i) request.protectedRoots.push_back(readPath(pipe, false));
  const auto size = readLength(pipe, 10u * 1024u * 1024u);
  request.pdf.resize(size);
  readExact(pipe, request.pdf.data(), size);
  DWORD extra = 0;
  char byte;
  const auto ok = ReadFile(pipe, &byte, 1, &extra, nullptr);
  require(ok ? extra == 0 : GetLastError() == ERROR_BROKEN_PIPE);
  return request;
}
}
