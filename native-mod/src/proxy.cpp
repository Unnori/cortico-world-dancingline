#include "proxy.h"

static HMODULE g_hRealHid = nullptr;
extern "C" FARPROC p_procs[47] = { nullptr };

static const char* kHidExportNames[47] = {
    "HidD_FlushQueue", "HidD_FreePreparsedData", "HidD_GetAttributes", "HidD_GetConfiguration", "HidD_GetFeature",
    "HidD_GetHidGuid", "HidD_GetIndexedString", "HidD_GetInputReport", "HidD_GetManufacturerString", "HidD_GetMsGenreDescriptor",
    "HidD_GetNumInputBuffers", "HidD_GetPhysicalDescriptor", "HidD_GetPreparsedData", "HidD_GetProductString", "HidD_GetSerialNumberString",
    "HidD_Hello", "HidD_SetConfiguration", "HidD_SetFeature", "HidD_SetNumInputBuffers", "HidD_SetOutputReport",
    "HidP_GetButtonArray", "HidP_GetButtonCaps", "HidP_GetCaps", "HidP_GetData", "HidP_GetExtendedAttributes",
    "HidP_GetLinkCollectionNodes", "HidP_GetScaledUsageValue", "HidP_GetSpecificButtonCaps", "HidP_GetSpecificValueCaps", "HidP_GetUsageValue",
    "HidP_GetUsageValueArray", "HidP_GetUsages", "HidP_GetUsagesEx", "HidP_GetValueCaps", "HidP_GetVersionInternal",
    "HidP_InitializeReportForID", "HidP_MaxDataListLength", "HidP_MaxUsageListLength", "HidP_SetButtonArray", "HidP_SetData",
    "HidP_SetScaledUsageValue", "HidP_SetUsageValue", "HidP_SetUsageValueArray", "HidP_SetUsages", "HidP_TranslateUsagesToI8042ScanCodes",
    "HidP_UnsetUsages", "HidP_UsageListDifference"
};

void SetupProxy() {
    wchar_t path[MAX_PATH] = {};
    UINT len = GetSystemDirectoryW(path, MAX_PATH);
    if (len == 0 || len + 10 >= MAX_PATH) return;
    lstrcatW(path, L"\\hid.dll");
    g_hRealHid = LoadLibraryW(path);
    if (!g_hRealHid) return;

    for (int i = 0; i < 47; ++i) {
        p_procs[i] = GetProcAddress(g_hRealHid, kHidExportNames[i]);
    }
}

void CleanupProxy() {
    if (g_hRealHid) {
        FreeLibrary(g_hRealHid);
        g_hRealHid = nullptr;
    }
}

extern "C" void HidD_FlushQueue_wrapper();
#pragma comment(linker, "/export:HidD_FlushQueue=HidD_FlushQueue_wrapper")
extern "C" void HidD_FreePreparsedData_wrapper();
#pragma comment(linker, "/export:HidD_FreePreparsedData=HidD_FreePreparsedData_wrapper")
extern "C" void HidD_GetAttributes_wrapper();
#pragma comment(linker, "/export:HidD_GetAttributes=HidD_GetAttributes_wrapper")
extern "C" void HidD_GetConfiguration_wrapper();
#pragma comment(linker, "/export:HidD_GetConfiguration=HidD_GetConfiguration_wrapper")
extern "C" void HidD_GetFeature_wrapper();
#pragma comment(linker, "/export:HidD_GetFeature=HidD_GetFeature_wrapper")
extern "C" void HidD_GetHidGuid_wrapper();
#pragma comment(linker, "/export:HidD_GetHidGuid=HidD_GetHidGuid_wrapper")
extern "C" void HidD_GetIndexedString_wrapper();
#pragma comment(linker, "/export:HidD_GetIndexedString=HidD_GetIndexedString_wrapper")
extern "C" void HidD_GetInputReport_wrapper();
#pragma comment(linker, "/export:HidD_GetInputReport=HidD_GetInputReport_wrapper")
extern "C" void HidD_GetManufacturerString_wrapper();
#pragma comment(linker, "/export:HidD_GetManufacturerString=HidD_GetManufacturerString_wrapper")
extern "C" void HidD_GetMsGenreDescriptor_wrapper();
#pragma comment(linker, "/export:HidD_GetMsGenreDescriptor=HidD_GetMsGenreDescriptor_wrapper")
extern "C" void HidD_GetNumInputBuffers_wrapper();
#pragma comment(linker, "/export:HidD_GetNumInputBuffers=HidD_GetNumInputBuffers_wrapper")
extern "C" void HidD_GetPhysicalDescriptor_wrapper();
#pragma comment(linker, "/export:HidD_GetPhysicalDescriptor=HidD_GetPhysicalDescriptor_wrapper")
extern "C" void HidD_GetPreparsedData_wrapper();
#pragma comment(linker, "/export:HidD_GetPreparsedData=HidD_GetPreparsedData_wrapper")
extern "C" void HidD_GetProductString_wrapper();
#pragma comment(linker, "/export:HidD_GetProductString=HidD_GetProductString_wrapper")
extern "C" void HidD_GetSerialNumberString_wrapper();
#pragma comment(linker, "/export:HidD_GetSerialNumberString=HidD_GetSerialNumberString_wrapper")
extern "C" void HidD_Hello_wrapper();
#pragma comment(linker, "/export:HidD_Hello=HidD_Hello_wrapper")
extern "C" void HidD_SetConfiguration_wrapper();
#pragma comment(linker, "/export:HidD_SetConfiguration=HidD_SetConfiguration_wrapper")
extern "C" void HidD_SetFeature_wrapper();
#pragma comment(linker, "/export:HidD_SetFeature=HidD_SetFeature_wrapper")
extern "C" void HidD_SetNumInputBuffers_wrapper();
#pragma comment(linker, "/export:HidD_SetNumInputBuffers=HidD_SetNumInputBuffers_wrapper")
extern "C" void HidD_SetOutputReport_wrapper();
#pragma comment(linker, "/export:HidD_SetOutputReport=HidD_SetOutputReport_wrapper")
extern "C" void HidP_GetButtonArray_wrapper();
#pragma comment(linker, "/export:HidP_GetButtonArray=HidP_GetButtonArray_wrapper")
extern "C" void HidP_GetButtonCaps_wrapper();
#pragma comment(linker, "/export:HidP_GetButtonCaps=HidP_GetButtonCaps_wrapper")
extern "C" void HidP_GetCaps_wrapper();
#pragma comment(linker, "/export:HidP_GetCaps=HidP_GetCaps_wrapper")
extern "C" void HidP_GetData_wrapper();
#pragma comment(linker, "/export:HidP_GetData=HidP_GetData_wrapper")
extern "C" void HidP_GetExtendedAttributes_wrapper();
#pragma comment(linker, "/export:HidP_GetExtendedAttributes=HidP_GetExtendedAttributes_wrapper")
extern "C" void HidP_GetLinkCollectionNodes_wrapper();
#pragma comment(linker, "/export:HidP_GetLinkCollectionNodes=HidP_GetLinkCollectionNodes_wrapper")
extern "C" void HidP_GetScaledUsageValue_wrapper();
#pragma comment(linker, "/export:HidP_GetScaledUsageValue=HidP_GetScaledUsageValue_wrapper")
extern "C" void HidP_GetSpecificButtonCaps_wrapper();
#pragma comment(linker, "/export:HidP_GetSpecificButtonCaps=HidP_GetSpecificButtonCaps_wrapper")
extern "C" void HidP_GetSpecificValueCaps_wrapper();
#pragma comment(linker, "/export:HidP_GetSpecificValueCaps=HidP_GetSpecificValueCaps_wrapper")
extern "C" void HidP_GetUsageValue_wrapper();
#pragma comment(linker, "/export:HidP_GetUsageValue=HidP_GetUsageValue_wrapper")
extern "C" void HidP_GetUsageValueArray_wrapper();
#pragma comment(linker, "/export:HidP_GetUsageValueArray=HidP_GetUsageValueArray_wrapper")
extern "C" void HidP_GetUsages_wrapper();
#pragma comment(linker, "/export:HidP_GetUsages=HidP_GetUsages_wrapper")
extern "C" void HidP_GetUsagesEx_wrapper();
#pragma comment(linker, "/export:HidP_GetUsagesEx=HidP_GetUsagesEx_wrapper")
extern "C" void HidP_GetValueCaps_wrapper();
#pragma comment(linker, "/export:HidP_GetValueCaps=HidP_GetValueCaps_wrapper")
extern "C" void HidP_GetVersionInternal_wrapper();
#pragma comment(linker, "/export:HidP_GetVersionInternal=HidP_GetVersionInternal_wrapper")
extern "C" void HidP_InitializeReportForID_wrapper();
#pragma comment(linker, "/export:HidP_InitializeReportForID=HidP_InitializeReportForID_wrapper")
extern "C" void HidP_MaxDataListLength_wrapper();
#pragma comment(linker, "/export:HidP_MaxDataListLength=HidP_MaxDataListLength_wrapper")
extern "C" void HidP_MaxUsageListLength_wrapper();
#pragma comment(linker, "/export:HidP_MaxUsageListLength=HidP_MaxUsageListLength_wrapper")
extern "C" void HidP_SetButtonArray_wrapper();
#pragma comment(linker, "/export:HidP_SetButtonArray=HidP_SetButtonArray_wrapper")
extern "C" void HidP_SetData_wrapper();
#pragma comment(linker, "/export:HidP_SetData=HidP_SetData_wrapper")
extern "C" void HidP_SetScaledUsageValue_wrapper();
#pragma comment(linker, "/export:HidP_SetScaledUsageValue=HidP_SetScaledUsageValue_wrapper")
extern "C" void HidP_SetUsageValue_wrapper();
#pragma comment(linker, "/export:HidP_SetUsageValue=HidP_SetUsageValue_wrapper")
extern "C" void HidP_SetUsageValueArray_wrapper();
#pragma comment(linker, "/export:HidP_SetUsageValueArray=HidP_SetUsageValueArray_wrapper")
extern "C" void HidP_SetUsages_wrapper();
#pragma comment(linker, "/export:HidP_SetUsages=HidP_SetUsages_wrapper")
extern "C" void HidP_TranslateUsagesToI8042ScanCodes_wrapper();
#pragma comment(linker, "/export:HidP_TranslateUsagesToI8042ScanCodes=HidP_TranslateUsagesToI8042ScanCodes_wrapper")
extern "C" void HidP_UnsetUsages_wrapper();
#pragma comment(linker, "/export:HidP_UnsetUsages=HidP_UnsetUsages_wrapper")
extern "C" void HidP_UsageListDifference_wrapper();
#pragma comment(linker, "/export:HidP_UsageListDifference=HidP_UsageListDifference_wrapper")
