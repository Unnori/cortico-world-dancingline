#include "il2cpp_bridge.h"
#include <share.h>
#include <cstdio>
#include <cstdarg>
#include <cstring>
#include <unordered_set>
#include <algorithm>

namespace dlcomp {

namespace {

CRITICAL_SECTION g_logCs;
bool g_logInit = false;
FILE* g_logFile = nullptr;

HMODULE g_selfModule = nullptr;
HMODULE g_hUnityPlayer = nullptr;
HMODULE g_hGameAssembly = nullptr;
bool g_gameAssemblyProcessed = false;
bool g_postInitRan = false;
volatile LONG g_mainTickActive = 0;

std::string g_gameDir;
std::string g_companionDir;

ReadyCallback g_onReady = nullptr;
MainTickCallback g_onMainTick = nullptr;

using FnLoadLibraryA = HMODULE(WINAPI*)(LPCSTR);
using FnLoadLibraryW = HMODULE(WINAPI*)(LPCWSTR);
using FnLoadLibraryExA = HMODULE(WINAPI*)(LPCSTR, HANDLE, DWORD);
using FnLoadLibraryExW = HMODULE(WINAPI*)(LPCWSTR, HANDLE, DWORD);
using FnGetProcAddress = FARPROC(WINAPI*)(HMODULE, LPCSTR);
using FnPeekMessageA = BOOL(WINAPI*)(LPMSG, HWND, UINT, UINT, UINT);

FnLoadLibraryA g_origLoadLibraryA = nullptr;
FnLoadLibraryW g_origLoadLibraryW = nullptr;
FnLoadLibraryExA g_origLoadLibraryExA = nullptr;
FnLoadLibraryExW g_origLoadLibraryExW = nullptr;
FnGetProcAddress g_origGetProcAddress = nullptr;
FnPeekMessageA g_origPeekMessageA = nullptr;

FnIl2CppInit g_realIl2CppInit = nullptr;
FnIl2CppInitUtf16 g_realIl2CppInitUtf16 = nullptr;

std::unordered_map<std::string, std::string> g_obfToStd;
std::unordered_map<std::string, FARPROC> g_il2cppRaw;
Il2CppApi g_api;

const MethodInfo* g_unityObjBool = nullptr;
bool g_unityObjBoolSearched = false;

const char* kIl2CppFuncNames[230] = {
    "il2cpp_init", "il2cpp_init_utf16", "il2cpp_shutdown", "il2cpp_set_config_dir", "il2cpp_set_data_dir",
    "il2cpp_set_temp_dir", "il2cpp_set_commandline_arguments", "il2cpp_set_commandline_arguments_utf16",
    "il2cpp_set_config_utf16", "il2cpp_set_config", "il2cpp_set_memory_callbacks", "il2cpp_get_corlib",
    "il2cpp_add_internal_call", "il2cpp_resolve_icall", "il2cpp_alloc", "il2cpp_free",
    "il2cpp_array_class_get", "il2cpp_array_length", "il2cpp_array_get_byte_length", "il2cpp_array_new",
    "il2cpp_array_new_specific", "il2cpp_array_new_full", "il2cpp_bounded_array_class_get", "il2cpp_array_element_size",
    "il2cpp_assembly_get_image", "il2cpp_class_for_each", "il2cpp_class_enum_basetype", "il2cpp_class_is_inited",
    "il2cpp_class_is_generic", "il2cpp_class_is_inflated", "il2cpp_class_is_assignable_from", "il2cpp_class_is_subclass_of",
    "il2cpp_class_has_parent", "il2cpp_class_from_il2cpp_type", "il2cpp_class_from_name", "il2cpp_class_from_system_type",
    "il2cpp_class_get_element_class", "il2cpp_class_get_events", "il2cpp_class_get_fields", "il2cpp_class_get_nested_types",
    "il2cpp_class_get_interfaces", "il2cpp_class_get_properties", "il2cpp_class_get_property_from_name",
    "il2cpp_class_get_field_from_name", "il2cpp_class_get_methods", "il2cpp_class_get_method_from_name",
    "il2cpp_class_get_name", "il2cpp_type_get_name_chunked", "il2cpp_class_get_namespace", "il2cpp_class_get_parent",
    "il2cpp_class_get_declaring_type", "il2cpp_class_instance_size", "il2cpp_class_num_fields", "il2cpp_class_is_valuetype",
    "il2cpp_class_value_size", "il2cpp_class_is_blittable", "il2cpp_class_get_flags", "il2cpp_class_is_abstract",
    "il2cpp_class_is_interface", "il2cpp_class_array_element_size", "il2cpp_class_from_type", "il2cpp_class_get_type",
    "il2cpp_class_get_type_token", "il2cpp_class_has_attribute", "il2cpp_class_has_references", "il2cpp_class_is_enum",
    "il2cpp_class_get_image", "il2cpp_class_get_assemblyname", "il2cpp_class_get_rank", "il2cpp_class_get_data_size",
    "il2cpp_class_get_static_field_data", "il2cpp_class_get_bitmap_size", "il2cpp_class_get_bitmap",
    "il2cpp_stats_dump_to_file", "il2cpp_stats_get_value", "il2cpp_domain_get", "il2cpp_domain_assembly_open",
    "il2cpp_domain_get_assemblies", "il2cpp_raise_exception", "il2cpp_exception_from_name_msg",
    "il2cpp_get_exception_argument_null", "il2cpp_format_exception", "il2cpp_format_stack_trace",
    "il2cpp_unhandled_exception", "il2cpp_native_stack_trace", "il2cpp_field_get_flags", "il2cpp_field_get_name",
    "il2cpp_field_get_parent", "il2cpp_field_get_offset", "il2cpp_field_get_type", "il2cpp_field_get_value",
    "il2cpp_field_get_value_object", "il2cpp_field_has_attribute", "il2cpp_field_set_value",
    "il2cpp_field_static_get_value", "il2cpp_field_static_set_value", "il2cpp_field_set_value_object",
    "il2cpp_field_is_literal", "il2cpp_gc_collect", "il2cpp_gc_collect_a_little", "il2cpp_gc_start_incremental_collection",
    "il2cpp_gc_disable", "il2cpp_gc_enable", "il2cpp_gc_is_disabled", "il2cpp_gc_set_mode",
    "il2cpp_gc_get_max_time_slice_ns", "il2cpp_gc_set_max_time_slice_ns", "il2cpp_gc_is_incremental",
    "il2cpp_gc_get_used_size", "il2cpp_gc_get_heap_size", "il2cpp_gc_wbarrier_set_field", "il2cpp_gc_has_strict_wbarriers",
    "il2cpp_gc_set_external_allocation_tracker", "il2cpp_gc_set_external_wbarrier_tracker", "il2cpp_gc_foreach_heap",
    "il2cpp_stop_gc_world", "il2cpp_start_gc_world", "il2cpp_gc_alloc_fixed", "il2cpp_gc_free_fixed",
    "il2cpp_gchandle_new", "il2cpp_gchandle_new_weakref", "il2cpp_gchandle_get_target", "il2cpp_gchandle_free",
    "il2cpp_gchandle_foreach_get_target", "il2cpp_object_header_size", "il2cpp_array_object_header_size",
    "il2cpp_offset_of_array_length_in_array_object_header", "il2cpp_offset_of_array_bounds_in_array_object_header",
    "il2cpp_allocation_granularity", "il2cpp_unity_liveness_allocate_struct", "il2cpp_unity_liveness_calculation_from_root",
    "il2cpp_unity_liveness_calculation_from_statics", "il2cpp_unity_liveness_finalize", "il2cpp_unity_liveness_free_struct",
    "il2cpp_method_get_return_type", "il2cpp_method_get_declaring_type", "il2cpp_method_get_name",
    "il2cpp_method_get_from_reflection", "il2cpp_method_get_object", "il2cpp_method_is_generic",
    "il2cpp_method_is_inflated", "il2cpp_method_is_instance", "il2cpp_method_get_param_count",
    "il2cpp_method_get_param", "il2cpp_method_get_class", "il2cpp_method_has_attribute", "il2cpp_method_get_flags",
    "il2cpp_method_get_token", "il2cpp_method_get_param_name", "il2cpp_property_get_flags",
    "il2cpp_property_get_get_method", "il2cpp_property_get_set_method", "il2cpp_property_get_name",
    "il2cpp_property_get_parent", "il2cpp_object_get_class", "il2cpp_object_get_size",
    "il2cpp_object_get_virtual_method", "il2cpp_object_new", "il2cpp_object_unbox", "il2cpp_value_box",
    "il2cpp_monitor_enter", "il2cpp_monitor_try_enter", "il2cpp_monitor_exit", "il2cpp_monitor_pulse",
    "il2cpp_monitor_pulse_all", "il2cpp_monitor_wait", "il2cpp_monitor_try_wait", "il2cpp_runtime_invoke",
    "il2cpp_runtime_invoke_convert_args", "il2cpp_runtime_class_init", "il2cpp_runtime_object_init",
    "il2cpp_runtime_object_init_exception", "il2cpp_runtime_unhandled_exception_policy_set",
    "il2cpp_string_length", "il2cpp_string_chars", "il2cpp_string_new", "il2cpp_string_new_len",
    "il2cpp_string_new_utf16", "il2cpp_string_new_wrapper", "il2cpp_string_intern", "il2cpp_string_is_interned",
    "il2cpp_thread_current", "il2cpp_thread_attach", "il2cpp_thread_detach", "il2cpp_thread_get_all_attached_threads",
    "il2cpp_is_vm_thread", "il2cpp_current_thread_walk_frame_stack", "il2cpp_thread_walk_frame_stack",
    "il2cpp_current_thread_get_top_frame", "il2cpp_thread_get_top_frame", "il2cpp_current_thread_get_frame_at",
    "il2cpp_thread_get_frame_at", "il2cpp_current_thread_get_stack_depth", "il2cpp_thread_get_stack_depth",
    "il2cpp_override_stack_backtrace", "il2cpp_type_get_object", "il2cpp_type_get_type",
    "il2cpp_type_get_class_or_element_class", "il2cpp_type_get_name", "il2cpp_type_is_byref",
    "il2cpp_type_get_attrs", "il2cpp_type_equals", "il2cpp_type_get_assembly_qualified_name",
    "il2cpp_type_is_static", "il2cpp_type_is_pointer_type", "il2cpp_image_get_assembly", "il2cpp_image_get_name",
    "il2cpp_image_get_filename", "il2cpp_image_get_entry_point", "il2cpp_image_get_class_count", "il2cpp_image_get_class",
    "il2cpp_capture_memory_snapshot", "il2cpp_free_captured_memory_snapshot", "il2cpp_set_find_plugin_callback",
    "il2cpp_register_log_callback", "il2cpp_debugger_set_agent_options", "il2cpp_is_debugger_attached",
    "il2cpp_register_debugger_agent_transport", "il2cpp_debug_get_method_info", "il2cpp_unity_install_unitytls_interface",
    "il2cpp_custom_attrs_from_class", "il2cpp_custom_attrs_from_method", "il2cpp_custom_attrs_get_attr",
    "il2cpp_custom_attrs_has_attr", "il2cpp_custom_attrs_construct", "il2cpp_custom_attrs_free",
    "il2cpp_class_set_userdata", "il2cpp_class_get_userdata_offset", "il2cpp_set_default_thread_affinity",
    "il2cpp_unity_set_android_network_up_state_func"
};

void PopulateApiTable() {
    auto getFn = [](const char* n) -> FARPROC {
        auto it = g_il2cppRaw.find(n);
        return it != g_il2cppRaw.end() ? it->second : nullptr;
    };
    g_api.domain_get = reinterpret_cast<FnDomainGet>(getFn("il2cpp_domain_get"));
    g_api.domain_get_assemblies = reinterpret_cast<FnDomainGetAssemblies>(getFn("il2cpp_domain_get_assemblies"));
    g_api.assembly_get_image = reinterpret_cast<FnAssemblyGetImage>(getFn("il2cpp_assembly_get_image"));
    g_api.image_get_name = reinterpret_cast<FnImageGetName>(getFn("il2cpp_image_get_name"));
    g_api.class_from_name = reinterpret_cast<FnClassFromName>(getFn("il2cpp_class_from_name"));
    g_api.class_get_name = reinterpret_cast<FnClassGetName>(getFn("il2cpp_class_get_name"));
    g_api.class_get_parent = reinterpret_cast<FnClassGetParent>(getFn("il2cpp_class_get_parent"));
    g_api.class_get_methods = reinterpret_cast<FnClassGetMethods>(getFn("il2cpp_class_get_methods"));
    g_api.class_get_method_from_name = reinterpret_cast<FnClassGetMethodFromName>(getFn("il2cpp_class_get_method_from_name"));
    g_api.method_get_name = reinterpret_cast<FnMethodGetName>(getFn("il2cpp_method_get_name"));
    g_api.method_get_param_count = reinterpret_cast<FnMethodGetParamCount>(getFn("il2cpp_method_get_param_count"));
    g_api.method_get_param = reinterpret_cast<FnMethodGetParam>(getFn("il2cpp_method_get_param"));
    g_api.class_get_fields = reinterpret_cast<FnClassGetFields>(getFn("il2cpp_class_get_fields"));
    g_api.class_get_field_from_name = reinterpret_cast<FnClassGetFieldFromName>(getFn("il2cpp_class_get_field_from_name"));
    g_api.field_get_name = reinterpret_cast<FnFieldGetName>(getFn("il2cpp_field_get_name"));
    g_api.field_get_type = reinterpret_cast<FnFieldGetType>(getFn("il2cpp_field_get_type"));
    g_api.field_get_value = reinterpret_cast<FnFieldGetValue>(getFn("il2cpp_field_get_value"));
    g_api.class_get_type = reinterpret_cast<FnClassGetType>(getFn("il2cpp_class_get_type"));
    g_api.type_get_object = reinterpret_cast<FnTypeGetObject>(getFn("il2cpp_type_get_object"));
    g_api.type_get_name = reinterpret_cast<FnTypeGetName>(getFn("il2cpp_type_get_name"));
    g_api.runtime_invoke = reinterpret_cast<FnRuntimeInvoke>(getFn("il2cpp_runtime_invoke"));
    g_api.thread_current = reinterpret_cast<FnThreadCurrent>(getFn("il2cpp_thread_current"));
    g_api.thread_attach = reinterpret_cast<FnThreadAttach>(getFn("il2cpp_thread_attach"));
    g_api.object_new = reinterpret_cast<FnObjectNew>(getFn("il2cpp_object_new"));
    g_api.object_get_class = reinterpret_cast<FnObjectGetClass>(getFn("il2cpp_object_get_class"));
    g_api.object_unbox = reinterpret_cast<FnObjectUnbox>(getFn("il2cpp_object_unbox"));
    g_api.object_get_virtual_method = reinterpret_cast<FnObjectGetVirtualMethod>(getFn("il2cpp_object_get_virtual_method"));
    g_api.array_new = reinterpret_cast<FnArrayNew>(getFn("il2cpp_array_new"));
    g_api.array_length = reinterpret_cast<FnArrayLength>(getFn("il2cpp_array_length"));
    g_api.string_new = reinterpret_cast<FnStringNew>(getFn("il2cpp_string_new"));
    g_api.get_corlib = reinterpret_cast<FnGetCorlib>(getFn("il2cpp_get_corlib"));
    g_api.free_mem = reinterpret_cast<FnFree>(getFn("il2cpp_free"));
    g_api.image_get_class_count = reinterpret_cast<FnImageGetClassCount>(getFn("il2cpp_image_get_class_count"));
    g_api.image_get_class = reinterpret_cast<FnImageGetClass>(getFn("il2cpp_image_get_class"));
    g_api.class_is_enum = reinterpret_cast<FnClassIsEnum>(getFn("il2cpp_class_is_enum"));
    g_api.type_get_class = reinterpret_cast<FnTypeGetClassOrElem>(getFn("il2cpp_type_get_class_or_element_class"));
    g_api.field_static_get_value = reinterpret_cast<FnFieldStaticGetVal>(getFn("il2cpp_field_static_get_value"));
    g_api.field_get_flags = reinterpret_cast<FnFieldGetFlags>(getFn("il2cpp_field_get_flags"));
    g_api.gchandle_new = reinterpret_cast<FnGcHandleNew>(getFn("il2cpp_gchandle_new"));
    g_api.gchandle_free = reinterpret_cast<FnGcHandleFree>(getFn("il2cpp_gchandle_free"));
}

bool FindSection(HMODULE mod, const char* secName, uint8_t** outStart, size_t* outSize) {
    auto* base = reinterpret_cast<uint8_t*>(mod);
    auto* dos = reinterpret_cast<IMAGE_DOS_HEADER*>(base);
    if (dos->e_magic != IMAGE_DOS_SIGNATURE) return false;
    auto* nt = reinterpret_cast<IMAGE_NT_HEADERS*>(base + dos->e_lfanew);
    if (nt->Signature != IMAGE_NT_SIGNATURE) return false;
    auto* sec = IMAGE_FIRST_SECTION(nt);
    size_t nlen = strlen(secName);
    for (WORD i = 0; i < nt->FileHeader.NumberOfSections; ++i) {
        if (memcmp(sec[i].Name, secName, nlen) == 0 && (nlen == 8 || sec[i].Name[nlen] == '\0')) {
            *outStart = base + sec[i].VirtualAddress;
            *outSize = sec[i].Misc.VirtualSize;
            return true;
        }
    }
    return false;
}

void PatchBytes(void* addr, const uint8_t* data, size_t len) {
    DWORD oldProt = 0;
    if (VirtualProtect(addr, len, PAGE_EXECUTE_READWRITE, &oldProt)) {
        memcpy(addr, data, len);
        VirtualProtect(addr, len, oldProt, &oldProt);
        FlushInstructionCache(GetCurrentProcess(), addr, len);
    }
}

void PatchGameAssembly(HMODULE hGA) {
    uint8_t* textStart = nullptr;
    size_t textSize = 0;
    if (!FindSection(hGA, ".text", &textStart, &textSize)) return;

    for (size_t i = 0; i + 24 <= textSize; ++i) {
        uint8_t* p = textStart + i;
        if (p[0] == 0x4C && p[1] == 0x8B && p[5] == 0x85 && p[7] == 0x0F && p[8] == 0x84 &&
            p[13] == 0x0F && p[14] == 0x57 && p[15] == 0xC0 && p[16] == 0x0F && p[17] == 0x11 &&
            p[20] == 0x4C && p[21] == 0x89) {
            uint8_t jmpPatch[2] = { 0x90, 0xE9 };
            PatchBytes(p + 7, jmpPatch, 2);
            Log("Patched DllDetection at offset 0x%zx", i);
        }
    }

    const uint8_t trapPat[11] = { 0xC7, 0x04, 0x25, 0x00, 0x00, 0x00, 0x00, 0xD1, 0xEA, 0x0D, 0x00 };
    const uint8_t nops[11] = { 0x90, 0x90, 0x90, 0x90, 0x90, 0x90, 0x90, 0x90, 0x90, 0x90, 0x90 };
    int trapCount = 0;
    for (size_t i = 0; i + 11 <= textSize; ++i) {
        if (memcmp(textStart + i, trapPat, 11) == 0) {
            PatchBytes(textStart + i, nops, 11);
            trapCount++;
        }
    }
    Log("Patched %d caller trap(s)", trapCount);
}

std::unordered_set<std::string> CollectGameAssemblyExports(HMODULE hGA) {
    std::unordered_set<std::string> exports;
    auto* base = reinterpret_cast<uint8_t*>(hGA);
    auto* dos = reinterpret_cast<IMAGE_DOS_HEADER*>(base);
    auto* nt = reinterpret_cast<IMAGE_NT_HEADERS*>(base + dos->e_lfanew);
    auto& expDirEntry = nt->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_EXPORT];
    if (!expDirEntry.VirtualAddress) return exports;
    auto* exp = reinterpret_cast<IMAGE_EXPORT_DIRECTORY*>(base + expDirEntry.VirtualAddress);
    auto* names = reinterpret_cast<DWORD*>(base + exp->AddressOfNames);
    for (DWORD i = 0; i < exp->NumberOfNames; ++i) {
        exports.emplace(reinterpret_cast<const char*>(base + names[i]));
    }
    return exports;
}

void ScanUnityPlayerIl2CppBindings(HMODULE hUP, HMODULE hGA) {
    uint8_t* rdataStart = nullptr; size_t rdataSize = 0;
    uint8_t* textStart = nullptr; size_t textSize = 0;
    if (!FindSection(hUP, ".rdata", &rdataStart, &rdataSize) || !FindSection(hUP, ".text", &textStart, &textSize)) return;

    uintptr_t strAddr = 0;
    for (size_t i = 0; i + 17 <= rdataSize; ++i) {
        if (memcmp(rdataStart + i, "GameAssembly.dll", 17) == 0) {
            strAddr = reinterpret_cast<uintptr_t>(rdataStart + i);
            break;
        }
    }
    if (!strAddr) return;

    uintptr_t bindFn = 0;
    for (size_t i = 0; i + 4 <= textSize; ++i) {
        int32_t disp = *reinterpret_cast<int32_t*>(textStart + i);
        if (reinterpret_cast<uintptr_t>(textStart + i) + 4 + disp == strAddr) {
            for (size_t k = i + 4; k + 5 <= std::min(textSize, i + 200); ++k) {
                if (textStart[k] == 0xE8) {
                    int32_t rel = *reinterpret_cast<int32_t*>(textStart + k + 1);
                    uintptr_t cand = reinterpret_cast<uintptr_t>(textStart + k) + 5 + rel;
                    if (cand >= reinterpret_cast<uintptr_t>(textStart) &&
                        cand < reinterpret_cast<uintptr_t>(textStart + textSize)) {
                        bindFn = cand;
                        break;
                    }
                }
            }
            if (bindFn) break;
        }
    }
    if (!bindFn) return;

    auto gaExports = CollectGameAssemblyExports(hGA);
    struct BindingPair { uintptr_t gvar; std::string obfName; };
    std::vector<BindingPair> pairs;
    const uint8_t* fnBytes = reinterpret_cast<const uint8_t*>(bindFn);
    size_t maxScan = std::min<size_t>(0x6000, reinterpret_cast<uintptr_t>(textStart + textSize) - bindFn);
    std::string lastStr;

    for (size_t i = 0; i + 8 <= maxScan; ++i) {
        if (fnBytes[i] == 0xCC && fnBytes[i + 1] == 0xCC && fnBytes[i + 2] == 0xCC && fnBytes[i + 3] == 0xCC &&
            fnBytes[i + 4] == 0xCC && fnBytes[i + 5] == 0xCC && fnBytes[i + 6] == 0xCC && fnBytes[i + 7] == 0xCC) break;
        uint8_t b0 = fnBytes[i], b1 = fnBytes[i + 1], b2 = fnBytes[i + 2];
        if ((b0 == 0x48 || b0 == 0x4C) && b1 == 0x8D && (b2 & 0xC7) == 0x05) {
            int32_t disp = *reinterpret_cast<const int32_t*>(fnBytes + i + 3);
            uintptr_t ptr = bindFn + i + 7 + disp;
            if (ptr >= reinterpret_cast<uintptr_t>(rdataStart) && ptr < reinterpret_cast<uintptr_t>(rdataStart + rdataSize)) {
                const char* s = reinterpret_cast<const char*>(ptr);
                size_t len = strnlen(s, 64);
                if (len > 0 && len < 64) {
                    std::string cand(s, len);
                    if (gaExports.count(cand)) lastStr = cand;
                }
            }
        } else if (b0 == 0x48 && b1 == 0x89 && b2 == 0x05 && !lastStr.empty()) {
            int32_t disp = *reinterpret_cast<const int32_t*>(fnBytes + i + 3);
            pairs.push_back({ bindFn + i + 7 + disp, lastStr });
            lastStr.clear();
        }
    }

    std::sort(pairs.begin(), pairs.end(), [](const BindingPair& a, const BindingPair& b) { return a.gvar < b.gvar; });
    Log("Bindings discovered: %zu", pairs.size());
    size_t count = std::min<size_t>(pairs.size(), 230);
    for (size_t i = 0; i < count; ++i) g_obfToStd[pairs[i].obfName] = kIl2CppFuncNames[i];
}

void OnAfterIl2CppInit() {
    if (g_postInitRan) return;
    g_postInitRan = true;
    PopulateApiTable();
    Log("OnAfterIl2CppInit: resolved %zu IL2CPP APIs", g_il2cppRaw.size());
    if (g_onReady) g_onReady();
}

int Hook_il2cpp_init(const char* domain_name) {
    int ret = g_realIl2CppInit ? g_realIl2CppInit(domain_name) : 0;
    OnAfterIl2CppInit();
    return ret;
}

int Hook_il2cpp_init_utf16(const wchar_t* domain_name) {
    int ret = g_realIl2CppInitUtf16 ? g_realIl2CppInitUtf16(domain_name) : 0;
    OnAfterIl2CppInit();
    return ret;
}

void HandleLoadedModule(HMODULE hMod, const char* sourceName) {
    if (!hMod || g_gameAssemblyProcessed) return;
    HMODULE hGA = GetModuleHandleA("GameAssembly.dll");
    if (hMod == hGA || (sourceName && _stricmp(sourceName, "GameAssembly.dll") == 0)) {
        g_gameAssemblyProcessed = true;
        g_hGameAssembly = hGA ? hGA : hMod;
        PatchGameAssembly(g_hGameAssembly);
        ScanUnityPlayerIl2CppBindings(g_hUnityPlayer, g_hGameAssembly);
    }
}

void HandleLoadedModuleW(HMODULE hMod, const wchar_t* sourceName) {
    if (!hMod || g_gameAssemblyProcessed) return;
    HMODULE hGA = GetModuleHandleW(L"GameAssembly.dll");
    if (hMod == hGA || (sourceName && wcsstr(sourceName, L"GameAssembly.dll") != nullptr)) {
        g_gameAssemblyProcessed = true;
        g_hGameAssembly = hGA ? hGA : hMod;
        PatchGameAssembly(g_hGameAssembly);
        ScanUnityPlayerIl2CppBindings(g_hUnityPlayer, g_hGameAssembly);
    }
}

HMODULE WINAPI Hook_LoadLibraryA(LPCSTR lpLibFileName) {
    HMODULE h = g_origLoadLibraryA(lpLibFileName);
    HandleLoadedModule(h, lpLibFileName);
    return h;
}
HMODULE WINAPI Hook_LoadLibraryW(LPCWSTR lpLibFileName) {
    HMODULE h = g_origLoadLibraryW(lpLibFileName);
    HandleLoadedModuleW(h, lpLibFileName);
    return h;
}
HMODULE WINAPI Hook_LoadLibraryExA(LPCSTR lpLibFileName, HANDLE hFile, DWORD dwFlags) {
    HMODULE h = g_origLoadLibraryExA(lpLibFileName, hFile, dwFlags);
    HandleLoadedModule(h, lpLibFileName);
    return h;
}
HMODULE WINAPI Hook_LoadLibraryExW(LPCWSTR lpLibFileName, HANDLE hFile, DWORD dwFlags) {
    HMODULE h = g_origLoadLibraryExW(lpLibFileName, hFile, dwFlags);
    HandleLoadedModuleW(h, lpLibFileName);
    return h;
}

FARPROC WINAPI Hook_GetProcAddress(HMODULE hModule, LPCSTR lpProcName) {
    if (!g_gameAssemblyProcessed && hModule) {
        HMODULE hGA = GetModuleHandleA("GameAssembly.dll");
        if (hGA && hModule == hGA) HandleLoadedModule(hGA, "GameAssembly.dll");
    }
    FARPROC real = g_origGetProcAddress(hModule, lpProcName);
    if (hModule && hModule == g_hGameAssembly && reinterpret_cast<uintptr_t>(lpProcName) > 0xFFFF) {
        auto it = g_obfToStd.find(lpProcName);
        if (it != g_obfToStd.end()) {
            const std::string& stdName = it->second;
            g_il2cppRaw[stdName] = real;
            if (stdName == "il2cpp_init") {
                g_realIl2CppInit = reinterpret_cast<FnIl2CppInit>(real);
                return reinterpret_cast<FARPROC>(&Hook_il2cpp_init);
            }
            if (stdName == "il2cpp_init_utf16") {
                g_realIl2CppInitUtf16 = reinterpret_cast<FnIl2CppInitUtf16>(real);
                return reinterpret_cast<FARPROC>(&Hook_il2cpp_init_utf16);
            }
        }
    }
    return real;
}

BOOL WINAPI Hook_PeekMessageA(LPMSG lpMsg, HWND hWnd, UINT wMsgFilterMin, UINT wMsgFilterMax, UINT wRemoveMsg) {
    BOOL res = g_origPeekMessageA(lpMsg, hWnd, wMsgFilterMin, wMsgFilterMax, wRemoveMsg);
    if (!res && InterlockedCompareExchange(&g_mainTickActive, 0, 0) == 1 && g_onMainTick) {
        if (g_api.thread_current && g_api.thread_current() != nullptr) {
            g_onMainTick();
        }
    }
    return res;
}

bool HookUnityPlayerIAT(HMODULE hUP) {
    auto* base = reinterpret_cast<uint8_t*>(hUP);
    auto* dos = reinterpret_cast<IMAGE_DOS_HEADER*>(base);
    if (dos->e_magic != IMAGE_DOS_SIGNATURE) return false;
    auto* nt = reinterpret_cast<IMAGE_NT_HEADERS*>(base + dos->e_lfanew);
    if (nt->Signature != IMAGE_NT_SIGNATURE) return false;
    auto& impEntry = nt->OptionalHeader.DataDirectory[IMAGE_DIRECTORY_ENTRY_IMPORT];
    if (!impEntry.VirtualAddress) return false;

    auto* desc = reinterpret_cast<IMAGE_IMPORT_DESCRIPTOR*>(base + impEntry.VirtualAddress);
    int patched = 0;
    for (; desc->Name; ++desc) {
        const char* dllName = reinterpret_cast<const char*>(base + desc->Name);
        if (_stricmp(dllName, "KERNEL32.dll") != 0 && _stricmp(dllName, "USER32.dll") != 0) continue;

        auto* origThunk = reinterpret_cast<IMAGE_THUNK_DATA64*>(
            base + (desc->OriginalFirstThunk ? desc->OriginalFirstThunk : desc->FirstThunk));
        auto* firstThunk = reinterpret_cast<IMAGE_THUNK_DATA64*>(base + desc->FirstThunk);

        for (; origThunk->u1.AddressOfData; ++origThunk, ++firstThunk) {
            if (IMAGE_SNAP_BY_ORDINAL64(origThunk->u1.Ordinal)) continue;
            auto* ibn = reinterpret_cast<IMAGE_IMPORT_BY_NAME*>(base + origThunk->u1.AddressOfData);
            const char* fn = reinterpret_cast<const char*>(ibn->Name);

            void* replacement = nullptr;
            void** origSave = nullptr;
            if (strcmp(fn, "LoadLibraryA") == 0) { replacement = &Hook_LoadLibraryA; origSave = reinterpret_cast<void**>(&g_origLoadLibraryA); }
            else if (strcmp(fn, "LoadLibraryW") == 0) { replacement = &Hook_LoadLibraryW; origSave = reinterpret_cast<void**>(&g_origLoadLibraryW); }
            else if (strcmp(fn, "LoadLibraryExA") == 0) { replacement = &Hook_LoadLibraryExA; origSave = reinterpret_cast<void**>(&g_origLoadLibraryExA); }
            else if (strcmp(fn, "LoadLibraryExW") == 0) { replacement = &Hook_LoadLibraryExW; origSave = reinterpret_cast<void**>(&g_origLoadLibraryExW); }
            else if (strcmp(fn, "GetProcAddress") == 0) { replacement = &Hook_GetProcAddress; origSave = reinterpret_cast<void**>(&g_origGetProcAddress); }
            else if (strcmp(fn, "PeekMessageA") == 0) { replacement = &Hook_PeekMessageA; origSave = reinterpret_cast<void**>(&g_origPeekMessageA); }

            if (replacement) {
                DWORD oldProt = 0;
                if (VirtualProtect(&firstThunk->u1.Function, sizeof(ULONGLONG), PAGE_READWRITE, &oldProt)) {
                    *origSave = reinterpret_cast<void*>(firstThunk->u1.Function);
                    firstThunk->u1.Function = reinterpret_cast<ULONGLONG>(replacement);
                    VirtualProtect(&firstThunk->u1.Function, sizeof(ULONGLONG), oldProt, &oldProt);
                    patched++;
                }
            }
        }
    }
    Log("HookUnityPlayerIAT: patched %d import slots", patched);
    return patched > 0;
}

} // namespace

void InitBridge(HMODULE selfModule, ReadyCallback onReady, MainTickCallback onMainTick) {
    g_selfModule = selfModule;
    g_onReady = onReady;
    g_onMainTick = onMainTick;

    InitializeCriticalSection(&g_logCs);
    g_logInit = true;

    char path[MAX_PATH] = {};
    GetModuleFileNameA(selfModule, path, MAX_PATH);
    std::string p(path);
    size_t pos = p.find_last_of("\\/");
    g_gameDir = (pos != std::string::npos) ? p.substr(0, pos) : ".";
    g_companionDir = g_gameDir + "\\dl_companion";
    CreateDirectoryA(g_companionDir.c_str(), nullptr);

    std::string logPath = g_companionDir + "\\companion.log";
    g_logFile = _fsopen(logPath.c_str(), "w", _SH_DENYNO);

    Log("=== Dancing Line Companion Mod Phase 1 ===");
    Log("GameDir: %s", g_gameDir.c_str());

    g_hUnityPlayer = GetModuleHandleA("UnityPlayer.dll");
    if (g_hUnityPlayer) HookUnityPlayerIAT(g_hUnityPlayer);
}

void ShutdownBridge() {
    InterlockedExchange(&g_mainTickActive, 0);
    if (g_logFile) {
        fclose(g_logFile);
        g_logFile = nullptr;
    }
    if (g_logInit) {
        DeleteCriticalSection(&g_logCs);
        g_logInit = false;
    }
}

void SetMainTickActive(bool active) {
    InterlockedExchange(&g_mainTickActive, active ? 1 : 0);
}

void Log(const char* fmt, ...) {
    if (!g_logInit) return;
    EnterCriticalSection(&g_logCs);
    if (g_logFile) {
        SYSTEMTIME st;
        GetLocalTime(&st);
        fprintf(g_logFile, "[%02d:%02d:%02d.%03d][T%lu] ",
            st.wHour, st.wMinute, st.wSecond, st.wMilliseconds, GetCurrentThreadId());
        va_list ap;
        va_start(ap, fmt);
        vfprintf(g_logFile, fmt, ap);
        va_end(ap);
        fputc('\n', g_logFile);
        fflush(g_logFile);
    }
    LeaveCriticalSection(&g_logCs);
}

const std::string& GetGameDir() { return g_gameDir; }
const std::string& GetCompanionDir() { return g_companionDir; }
HMODULE GetGameAssemblyModule() { return g_hGameAssembly; }
Il2CppApi& Api() { return g_api; }

const Il2CppImage* FindAssemblyImage(const char* targetName) {
    if (!g_api.domain_get || !g_api.domain_get_assemblies || !g_api.assembly_get_image || !g_api.image_get_name) return nullptr;
    Il2CppDomain* dom = g_api.domain_get();
    if (!dom) return nullptr;
    size_t count = 0;
    const Il2CppAssembly** asms = g_api.domain_get_assemblies(dom, &count);
    for (size_t i = 0; i < count; ++i) {
        const Il2CppImage* img = g_api.assembly_get_image(asms[i]);
        if (!img) continue;
        const char* nm = g_api.image_get_name(img);
        if (nm && _stricmp(nm, targetName) == 0) return img;
    }
    return nullptr;
}

const MethodInfo* FindMethodUp(Il2CppClass* klass, const char* name, int argc) {
    if (!klass || !g_api.class_get_method_from_name) return nullptr;
    for (Il2CppClass* cur = klass; cur; cur = g_api.class_get_parent ? g_api.class_get_parent(cur) : nullptr) {
        const MethodInfo* m = g_api.class_get_method_from_name(cur, name, argc);
        if (m) return m;
    }
    return nullptr;
}

const MethodInfo* FindMethodExact(Il2CppClass* klass, const char* name, std::initializer_list<const char*> paramTypes) {
    if (!klass || !g_api.class_get_methods || !g_api.method_get_name || !g_api.method_get_param_count ||
        !g_api.method_get_param || !g_api.type_get_name) return nullptr;
    for (Il2CppClass* cur = klass; cur; cur = g_api.class_get_parent ? g_api.class_get_parent(cur) : nullptr) {
        void* iter = nullptr;
        while (const MethodInfo* m = g_api.class_get_methods(cur, &iter)) {
            const char* mn = g_api.method_get_name(m);
            if (!mn || strcmp(mn, name) != 0) continue;
            uint32_t pc = g_api.method_get_param_count(m);
            if (pc != paramTypes.size()) continue;
            bool match = true;
            uint32_t idx = 0;
            for (const char* expected : paramTypes) {
                char* actual = g_api.type_get_name(g_api.method_get_param(m, idx++));
                if (!actual || strcmp(actual, expected) != 0) match = false;
                if (actual && g_api.free_mem) g_api.free_mem(actual);
                if (!match) break;
            }
            if (match) return m;
        }
    }
    return nullptr;
}

FieldInfo* FindFieldUp(Il2CppClass* klass, const char* name) {
    if (!klass || !g_api.class_get_field_from_name) return nullptr;
    for (Il2CppClass* cur = klass; cur; cur = g_api.class_get_parent ? g_api.class_get_parent(cur) : nullptr) {
        FieldInfo* f = g_api.class_get_field_from_name(cur, name);
        if (f) return f;
    }
    return nullptr;
}

FieldInfo* FindFieldByTypeContains(Il2CppClass* klass, const char* typeSubstr) {
    if (!klass || !g_api.class_get_fields || !g_api.field_get_type || !g_api.type_get_name) return nullptr;
    for (Il2CppClass* cur = klass; cur; cur = g_api.class_get_parent ? g_api.class_get_parent(cur) : nullptr) {
        void* iter = nullptr;
        while (FieldInfo* f = g_api.class_get_fields(cur, &iter)) {
            char* tn = g_api.type_get_name(g_api.field_get_type(f));
            bool ok = (tn && strstr(tn, typeSubstr) != nullptr);
            if (tn && g_api.free_mem) g_api.free_mem(tn);
            if (ok) return f;
        }
    }
    return nullptr;
}

void* GetMethodPtr(const MethodInfo* m) {
    return m ? *reinterpret_cast<void* const*>(m) : nullptr;
}

std::string Il2CppStrToUtf8(Il2CppString* s) {
    if (!s || s->length <= 0) return {};
    int needed = WideCharToMultiByte(CP_UTF8, 0, s->chars, s->length, nullptr, 0, nullptr, nullptr);
    if (needed <= 0) return {};
    std::string out(needed, '\0');
    WideCharToMultiByte(CP_UTF8, 0, s->chars, s->length, &out[0], needed, nullptr, nullptr);
    return out;
}

Il2CppString* Utf8ToIl2CppStr(const std::string& s) {
    return g_api.string_new ? g_api.string_new(s.c_str()) : nullptr;
}

bool IsUnityObjectAlive(Il2CppObject* obj) {
    if (!obj) return false;
    if (!g_unityObjBoolSearched) {
        g_unityObjBoolSearched = true;
        const Il2CppImage* core = FindAssemblyImage("UnityEngine.CoreModule.dll");
        Il2CppClass* uObjCls = core && g_api.class_from_name ? g_api.class_from_name(core, "UnityEngine", "Object") : nullptr;
        if (uObjCls) g_unityObjBool = FindMethodExact(uObjCls, "op_Implicit", { "UnityEngine.Object" });
    }
    if (g_unityObjBool && g_api.runtime_invoke && g_api.object_unbox) {
        Il2CppException* exc = nullptr;
        void* args[1] = { obj };
        Il2CppObject* res = g_api.runtime_invoke(g_unityObjBool, nullptr, args, &exc);
        if (!exc && res) return *reinterpret_cast<bool*>(g_api.object_unbox(res));
    }
    // Fallback check on UnityEngine.Object.m_CachedPtr (+0x10 on x64)
    return *reinterpret_cast<void* const*>(reinterpret_cast<const uint8_t*>(obj) + 0x10) != nullptr;
}

bool ReadFileBytes(const std::string& path, std::vector<uint8_t>& out) {
    FILE* f = _fsopen(path.c_str(), "rb", _SH_DENYNO);
    if (!f) return false;
    fseek(f, 0, SEEK_END);
    long sz = ftell(f);
    fseek(f, 0, SEEK_SET);
    if (sz <= 0 || sz > 32 * 1024 * 1024) { fclose(f); return false; }
    out.resize(static_cast<size_t>(sz));
    size_t n = fread(out.data(), 1, out.size(), f);
    fclose(f);
    out.resize(n);
    return !out.empty();
}

bool ReadFileText(const std::string& path, std::string& out) {
    std::vector<uint8_t> bytes;
    if (!ReadFileBytes(path, bytes)) return false;
    // Strip UTF-8 BOM if present
    size_t offset = 0;
    if (bytes.size() >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF) offset = 3;
    out.assign(reinterpret_cast<const char*>(bytes.data() + offset), bytes.size() - offset);
    return true;
}

bool GetFileWriteTime64(const std::string& path, uint64_t& outFt) {
    WIN32_FILE_ATTRIBUTE_DATA fad{};
    if (!GetFileAttributesExA(path.c_str(), GetFileExInfoStandard, &fad)) return false;
    ULARGE_INTEGER u;
    u.LowPart = fad.ftLastWriteTime.dwLowDateTime;
    u.HighPart = fad.ftLastWriteTime.dwHighDateTime;
    outFt = u.QuadPart;
    return true;
}

} // namespace dlcomp
