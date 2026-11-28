#pragma once

#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>
#include <cstdint>
#include <string>
#include <vector>
#include <unordered_map>
#include <initializer_list>

namespace dlcomp {

struct Vector2 { float x, y; };
struct Vector3 { float x, y, z; };
struct Color { float r, g, b, a; };
struct Rect { float m_XMin, m_YMin, m_Width, m_Height; };

struct Il2CppDomain;
struct Il2CppAssembly;
struct Il2CppImage;
struct Il2CppClass;
struct MethodInfo;
struct FieldInfo;
struct Il2CppThread;
struct Il2CppObject { Il2CppClass* klass; void* monitor; };
struct Il2CppArray { Il2CppObject obj; void* bounds; uintptr_t max_length; };
struct Il2CppString { Il2CppObject obj; int32_t length; wchar_t chars[1]; };
struct Il2CppType;
struct Il2CppException;

using FnIl2CppInit = int(*)(const char*);
using FnIl2CppInitUtf16 = int(*)(const wchar_t*);
using FnDomainGet = Il2CppDomain*(*)();
using FnDomainGetAssemblies = const Il2CppAssembly**(*)(const Il2CppDomain*, size_t*);
using FnAssemblyGetImage = const Il2CppImage*(*)(const Il2CppAssembly*);
using FnImageGetName = const char*(*)(const Il2CppImage*);
using FnClassFromName = Il2CppClass*(*)(const Il2CppImage*, const char*, const char*);
using FnClassGetName = const char*(*)(Il2CppClass*);
using FnClassGetParent = Il2CppClass*(*)(Il2CppClass*);
using FnClassGetMethods = const MethodInfo*(*)(Il2CppClass*, void**);
using FnClassGetMethodFromName = const MethodInfo*(*)(Il2CppClass*, const char*, int);
using FnMethodGetName = const char*(*)(const MethodInfo*);
using FnMethodGetParamCount = uint32_t(*)(const MethodInfo*);
using FnMethodGetParam = const Il2CppType*(*)(const MethodInfo*, uint32_t);
using FnClassGetFields = FieldInfo*(*)(Il2CppClass*, void**);
using FnClassGetFieldFromName = FieldInfo*(*)(Il2CppClass*, const char*);
using FnFieldGetName = const char*(*)(FieldInfo*);
using FnFieldGetType = const Il2CppType*(*)(FieldInfo*);
using FnFieldGetValue = void(*)(Il2CppObject*, FieldInfo*, void*);
using FnClassGetType = const Il2CppType*(*)(Il2CppClass*);
using FnTypeGetObject = Il2CppObject*(*)(const Il2CppType*);
using FnTypeGetName = char*(*)(const Il2CppType*);
using FnRuntimeInvoke = Il2CppObject*(*)(const MethodInfo*, void*, void**, Il2CppException**);
using FnThreadCurrent = Il2CppThread*(*)();
using FnThreadAttach = Il2CppThread*(*)(Il2CppDomain*);
using FnObjectNew = Il2CppObject*(*)(const Il2CppClass*);
using FnObjectGetClass = Il2CppClass*(*)(Il2CppObject*);
using FnObjectUnbox = void*(*)(Il2CppObject*);
using FnObjectGetVirtualMethod = const MethodInfo*(*)(Il2CppObject*, const MethodInfo*);
using FnArrayNew = Il2CppArray*(*)(Il2CppClass*, uintptr_t);
using FnArrayLength = uint32_t(*)(Il2CppArray*);
using FnStringNew = Il2CppString*(*)(const char*);
using FnGetCorlib = const Il2CppImage*(*)();
using FnFree = void(*)(void*);
using FnImageGetClassCount = size_t(*)(const Il2CppImage*);
using FnImageGetClass = Il2CppClass*(*)(const Il2CppImage*, size_t);
using FnClassIsEnum = bool(*)(Il2CppClass*);
using FnTypeGetClassOrElem = Il2CppClass*(*)(const Il2CppType*);
using FnFieldStaticGetVal = void(*)(FieldInfo*, void*);
using FnFieldGetFlags = int(*)(FieldInfo*);
using FnGcHandleNew = uint32_t(*)(Il2CppObject*, bool);
using FnGcHandleFree = void(*)(uint32_t);

struct Il2CppApi {
    FnDomainGet domain_get = nullptr;
    FnDomainGetAssemblies domain_get_assemblies = nullptr;
    FnAssemblyGetImage assembly_get_image = nullptr;
    FnImageGetName image_get_name = nullptr;
    FnClassFromName class_from_name = nullptr;
    FnClassGetName class_get_name = nullptr;
    FnClassGetParent class_get_parent = nullptr;
    FnClassGetMethods class_get_methods = nullptr;
    FnClassGetMethodFromName class_get_method_from_name = nullptr;
    FnMethodGetName method_get_name = nullptr;
    FnMethodGetParamCount method_get_param_count = nullptr;
    FnMethodGetParam method_get_param = nullptr;
    FnClassGetFields class_get_fields = nullptr;
    FnClassGetFieldFromName class_get_field_from_name = nullptr;
    FnFieldGetName field_get_name = nullptr;
    FnFieldGetType field_get_type = nullptr;
    FnFieldGetValue field_get_value = nullptr;
    FnClassGetType class_get_type = nullptr;
    FnTypeGetObject type_get_object = nullptr;
    FnTypeGetName type_get_name = nullptr;
    FnRuntimeInvoke runtime_invoke = nullptr;
    FnThreadCurrent thread_current = nullptr;
    FnThreadAttach thread_attach = nullptr;
    FnObjectNew object_new = nullptr;
    FnObjectGetClass object_get_class = nullptr;
    FnObjectUnbox object_unbox = nullptr;
    FnObjectGetVirtualMethod object_get_virtual_method = nullptr;
    FnArrayNew array_new = nullptr;
    FnArrayLength array_length = nullptr;
    FnStringNew string_new = nullptr;
    FnGetCorlib get_corlib = nullptr;
    FnFree free_mem = nullptr;
    FnImageGetClassCount image_get_class_count = nullptr;
    FnImageGetClass image_get_class = nullptr;
    FnClassIsEnum class_is_enum = nullptr;
    FnTypeGetClassOrElem type_get_class = nullptr;
    FnFieldStaticGetVal field_static_get_value = nullptr;
    FnFieldGetFlags field_get_flags = nullptr;
    FnGcHandleNew gchandle_new = nullptr;
    FnGcHandleFree gchandle_free = nullptr;
};

using MainTickCallback = void(*)();
using ReadyCallback = void(*)();

void InitBridge(HMODULE selfModule, ReadyCallback onReady, MainTickCallback onMainTick);
void ShutdownBridge();
void SetMainTickActive(bool active);

void Log(const char* fmt, ...);
const std::string& GetGameDir();
const std::string& GetCompanionDir();
HMODULE GetGameAssemblyModule();

Il2CppApi& Api();
const Il2CppImage* FindAssemblyImage(const char* targetName);
const MethodInfo* FindMethodUp(Il2CppClass* klass, const char* name, int argc);
const MethodInfo* FindMethodExact(Il2CppClass* klass, const char* name, std::initializer_list<const char*> paramTypes);
FieldInfo* FindFieldUp(Il2CppClass* klass, const char* name);
FieldInfo* FindFieldByTypeContains(Il2CppClass* klass, const char* typeSubstr);
void* GetMethodPtr(const MethodInfo* m);

std::string Il2CppStrToUtf8(Il2CppString* s);
Il2CppString* Utf8ToIl2CppStr(const std::string& s);
bool IsUnityObjectAlive(Il2CppObject* obj);

bool ReadFileBytes(const std::string& path, std::vector<uint8_t>& out);
bool ReadFileText(const std::string& path, std::string& out);
bool GetFileWriteTime64(const std::string& path, uint64_t& outFt);

} // namespace dlcomp
