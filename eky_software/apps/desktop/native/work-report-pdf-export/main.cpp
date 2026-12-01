#include "request.hpp"
#include <cstring>

int wmain(int argc, wchar_t**) {
  using eky::Outcome;
  const ULONGLONG started = GetTickCount64();
  Outcome result = Outcome::failed;
  if (argc == 1 && GetFileType(GetStdHandle(STD_OUTPUT_HANDLE)) == FILE_TYPE_PIPE) {
    try {
      result = eky::exportPdf(eky::readRequest(GetStdHandle(STD_INPUT_HANDLE)), started);
    } catch (Outcome controlled) { result = controlled; }
      catch (...) { result = Outcome::unknown; }
  }
  const char* status = "unknown\n";
  switch (result) {
    case Outcome::saved: status = "saved\n"; break;
    case Outcome::savedCleanupPending: status = "savedCleanupPending\n"; break;
    case Outcome::exists: status = "exists\n"; break;
    case Outcome::unsupportedDestination: status = "unsupportedDestination\n"; break;
    case Outcome::failed: status = "failed\n"; break;
    case Outcome::unknown: break;
  }
  DWORD written = 0;
  const auto length = static_cast<DWORD>(std::strlen(status));
  return WriteFile(GetStdHandle(STD_OUTPUT_HANDLE), status, length, &written, nullptr) && written == length ? 0 : 1;
}
