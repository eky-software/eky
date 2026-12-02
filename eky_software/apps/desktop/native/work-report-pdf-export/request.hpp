#pragma once
#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <cstdint>
#include <string>
#include <vector>

namespace eky {
using Bytes = std::vector<unsigned char>;
struct Path {
  wchar_t drive;
  std::vector<std::wstring> parts;
};
struct Request {
  Path destination;
  std::vector<Path> protectedRoots;
  Bytes pdf;
};
enum class Outcome { saved, savedCleanupPending, exists, unsupportedDestination, failed, unknown };
Request readRequest(HANDLE pipe);
Outcome exportPdf(const Request& request, ULONGLONG started);
}
