#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#define NAPI_VERSION 3
#include <windows.h>
#include <bcrypt.h>
#include <ncrypt.h>
#include <node_api.h>

#include <array>
#include <cstring>

namespace {
constexpr wchar_t ProductionName[] = L"EKY-OfficeRead-Pilot-v1";
constexpr size_t DigestSize = 32;
constexpr size_t SignatureSize = 64;
constexpr unsigned char SpkiPrefix[] = {
    0x30, 0x59, 0x30, 0x13, 0x06, 0x07, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x02, 0x01,
    0x06, 0x08, 0x2a, 0x86, 0x48, 0xce, 0x3d, 0x03, 0x01, 0x07, 0x03, 0x42, 0x00, 0x04,
};
using PublicSpki = std::array<unsigned char, sizeof(SpkiPrefix) + SignatureSize>;

template <typename Function>
Function Resolve(HMODULE module, const char* name) {
    const FARPROC entry = module ? GetProcAddress(module, name) : nullptr;
    Function function = nullptr;
    static_assert(sizeof(entry) == sizeof(function));
    std::memcpy(&function, &entry, sizeof(function));
    return function;
}

// Electron exports the stable Node-API C ABI from the loading executable.
struct NodeApi {
    HMODULE host = GetModuleHandleW(nullptr);
    decltype(&napi_get_cb_info) callbackInfo = Resolve<decltype(callbackInfo)>(host, "napi_get_cb_info");
    decltype(&napi_get_buffer_info) bufferInfo = Resolve<decltype(bufferInfo)>(host, "napi_get_buffer_info");
    decltype(&napi_is_buffer) isBuffer = Resolve<decltype(isBuffer)>(host, "napi_is_buffer");
    decltype(&napi_create_buffer_copy) copyBuffer = Resolve<decltype(copyBuffer)>(host, "napi_create_buffer_copy");
    decltype(&napi_throw_error) throwError = Resolve<decltype(throwError)>(host, "napi_throw_error");
    decltype(&napi_define_properties) define = Resolve<decltype(define)>(host, "napi_define_properties");

    bool Ready() const { return callbackInfo && bufferInfo && isBuffer && copyBuffer && throwError && define; }
};
const NodeApi& Api() {
    static const NodeApi functions;
    return functions;
}

HMODULE LoadSystemNCrypt() {
    constexpr wchar_t suffix[] = L"\\ncrypt.dll";
    wchar_t path[MAX_PATH + ARRAYSIZE(suffix)]{};
    const UINT length = GetSystemDirectoryW(path, ARRAYSIZE(path));
    if (!length || length > ARRAYSIZE(path) - ARRAYSIZE(suffix)) return nullptr;
    std::memcpy(path + length, suffix, sizeof(suffix));
    HMODULE module = LoadLibraryExW(path, nullptr, LOAD_LIBRARY_SEARCH_SYSTEM32);
    if (!module) return nullptr;
    wchar_t loadedPath[ARRAYSIZE(path)]{};
    const DWORD loadedLength = GetModuleFileNameW(module, loadedPath, ARRAYSIZE(loadedPath));
    if (!loadedLength || loadedLength >= ARRAYSIZE(loadedPath) ||
        CompareStringOrdinal(path, -1, loadedPath, -1, TRUE) != CSTR_EQUAL) {
        FreeLibrary(module);
        return nullptr;
    }
    return module;
}

struct CngFunctions {
    // Keep the System32 library resident for the process so in-flight CNG handles stay valid.
    HMODULE module = LoadSystemNCrypt();
    decltype(&NCryptOpenStorageProvider) openProvider = Resolve<decltype(openProvider)>(module, "NCryptOpenStorageProvider");
    decltype(&NCryptOpenKey) openKey = Resolve<decltype(openKey)>(module, "NCryptOpenKey");
    decltype(&NCryptGetProperty) getProperty = Resolve<decltype(getProperty)>(module, "NCryptGetProperty");
    decltype(&NCryptExportKey) exportKey = Resolve<decltype(exportKey)>(module, "NCryptExportKey");
    decltype(&NCryptSignHash) signHash = Resolve<decltype(signHash)>(module, "NCryptSignHash");
    decltype(&NCryptFreeObject) freeObject = Resolve<decltype(freeObject)>(module, "NCryptFreeObject");

    bool Ready() const { return openProvider && openKey && getProperty && exportKey && signHash && freeObject; }
};
const CngFunctions& Cng() {
    static const CngFunctions functions;
    return functions;
}

class CngHandle {
public:
    CngHandle() = default;
    ~CngHandle() { if (handle_) Cng().freeObject(handle_); }
    CngHandle(const CngHandle&) = delete;
    CngHandle& operator=(const CngHandle&) = delete;
    NCRYPT_HANDLE Get() const { return handle_; }
    void Own(NCRYPT_HANDLE handle) { handle_ = handle; }
private:
    NCRYPT_HANDLE handle_ = 0;
};

bool ReadDword(NCRYPT_HANDLE handle, const wchar_t* name, DWORD& value) {
    DWORD size = 0;
    return Cng().getProperty(handle, name, reinterpret_cast<BYTE*>(&value), sizeof(value), &size, 0) == ERROR_SUCCESS &&
        size == sizeof(value);
}

bool HasText(NCRYPT_HANDLE handle, const wchar_t* name, const wchar_t* expected, size_t expectedBytes) {
    wchar_t value[128]{};
    DWORD size = 0;
    return Cng().getProperty(handle, name, reinterpret_cast<BYTE*>(value), sizeof(value), &size, 0) == ERROR_SUCCESS &&
        size == expectedBytes && std::memcmp(value, expected, size) == 0;
}

bool DescribeKey(NCRYPT_KEY_HANDLE key, PublicSpki& spki) {
    DWORD keyType = 0;
    DWORD exportPolicy = 0;
    DWORD usage = 0;
    if (!ReadDword(key, NCRYPT_KEY_TYPE_PROPERTY, keyType) || (keyType & NCRYPT_MACHINE_KEY_FLAG) ||
        !ReadDword(key, NCRYPT_EXPORT_POLICY_PROPERTY, exportPolicy) || exportPolicy != 0 ||
        !ReadDword(key, NCRYPT_KEY_USAGE_PROPERTY, usage) || usage != NCRYPT_ALLOW_SIGNING_FLAG ||
        !HasText(key, NCRYPT_NAME_PROPERTY, ProductionName, sizeof(ProductionName)) ||
        !HasText(key, NCRYPT_ALGORITHM_GROUP_PROPERTY, NCRYPT_ECDSA_ALGORITHM_GROUP,
            sizeof(NCRYPT_ECDSA_ALGORITHM_GROUP))) return false;

    std::array<unsigned char, sizeof(BCRYPT_ECCKEY_BLOB) + SignatureSize> blob{};
    DWORD size = 0;
    if (Cng().exportKey(key, 0, BCRYPT_ECCPUBLIC_BLOB, nullptr, blob.data(), static_cast<DWORD>(blob.size()),
        &size, 0) != ERROR_SUCCESS || size != blob.size()) return false;
    BCRYPT_ECCKEY_BLOB header{};
    std::memcpy(&header, blob.data(), sizeof(header));
    if (header.dwMagic != BCRYPT_ECDSA_PUBLIC_P256_MAGIC || header.cbKey != DigestSize) return false;
    std::memcpy(spki.data(), SpkiPrefix, sizeof(SpkiPrefix));
    std::memcpy(spki.data() + sizeof(SpkiPrefix), blob.data() + sizeof(header), SignatureSize);
    return true;
}

bool OpenOfficeKey(CngHandle& provider, CngHandle& key, PublicSpki& spki) {
    if (!Cng().Ready()) return false;
    NCRYPT_PROV_HANDLE providerHandle = 0;
    if (Cng().openProvider(&providerHandle, MS_PLATFORM_CRYPTO_PROVIDER, 0) != ERROR_SUCCESS) return false;
    provider.Own(providerHandle);
    DWORD implementation = 0;
    if (!ReadDword(providerHandle, NCRYPT_IMPL_TYPE_PROPERTY, implementation) || !(implementation & NCRYPT_IMPL_HARDWARE_FLAG)) {
        return false;
    }
    NCRYPT_KEY_HANDLE keyHandle = 0;
    if (Cng().openKey(providerHandle, &keyHandle, ProductionName, 0, NCRYPT_SILENT_FLAG) != ERROR_SUCCESS) return false;
    key.Own(keyHandle);
    return DescribeKey(keyHandle, spki);
}

napi_value Fail(napi_env env) {
    if (Api().throwError) Api().throwError(env, "office_device_unavailable", "office_device_unavailable");
    return nullptr;
}

bool Arguments(napi_env env, napi_callback_info info, size_t count, napi_value (&args)[3]) {
    size_t actual = ARRAYSIZE(args);
    return Api().callbackInfo(env, info, &actual, args, nullptr, nullptr) == napi_ok && actual == count;
}

template <size_t Size>
bool ReadBuffer(napi_env env, napi_value value, std::array<unsigned char, Size>& bytes) {
    bool isBuffer = false;
    void* data = nullptr;
    size_t size = 0;
    if (Api().isBuffer(env, value, &isBuffer) != napi_ok || !isBuffer ||
        Api().bufferInfo(env, value, &data, &size) != napi_ok || size != bytes.size() || !data) return false;
    std::memcpy(bytes.data(), data, bytes.size());
    return true;
}

template <size_t Size>
napi_value Copy(napi_env env, const std::array<unsigned char, Size>& bytes) {
    napi_value value = nullptr;
    if (Api().copyBuffer(env, bytes.size(), bytes.data(), nullptr, &value) != napi_ok) return Fail(env);
    return value;
}

napi_value ReadPublic(napi_env env, napi_callback_info info) {
    napi_value args[3]{};
    if (!Arguments(env, info, 0, args)) return Fail(env);
    CngHandle provider;
    CngHandle key;
    PublicSpki spki{};
    if (!OpenOfficeKey(provider, key, spki)) return Fail(env);
    return Copy(env, spki);
}

napi_value Sign(napi_env env, napi_callback_info info) {
    napi_value args[3]{};
    std::array<unsigned char, DigestSize> digest{};
    PublicSpki expected{};
    if (!Arguments(env, info, 2, args) || !ReadBuffer(env, args[0], digest) || !ReadBuffer(env, args[1], expected)) {
        return Fail(env);
    }
    CngHandle provider;
    CngHandle key;
    PublicSpki spki{};
    if (!OpenOfficeKey(provider, key, spki) || spki != expected) return Fail(env);
    std::array<unsigned char, SignatureSize> signature{};
    DWORD bytes = 0;
    if (Cng().signHash(key.Get(), nullptr, digest.data(), static_cast<DWORD>(digest.size()), signature.data(),
        static_cast<DWORD>(signature.size()), &bytes, NCRYPT_SILENT_FLAG) != ERROR_SUCCESS || bytes != signature.size()) {
        return Fail(env);
    }
    return Copy(env, signature);
}
}  // namespace

NAPI_MODULE_INIT() {
    if (!Api().Ready()) return Fail(env);
    const napi_property_descriptor exportsList[] = {
        {"readPublic", nullptr, ReadPublic, nullptr, nullptr, nullptr, napi_default, nullptr},
        {"sign", nullptr, Sign, nullptr, nullptr, nullptr, napi_default, nullptr},
    };
    if (Api().define(env, exports, ARRAYSIZE(exportsList), exportsList) != napi_ok) return Fail(env);
    return exports;
}
