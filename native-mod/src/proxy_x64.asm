.data
extern p_procs:QWORD
.code
HidD_FlushQueue_wrapper proc
    jmp qword ptr [p_procs + 0]
HidD_FlushQueue_wrapper endp
HidD_FreePreparsedData_wrapper proc
    jmp qword ptr [p_procs + 8]
HidD_FreePreparsedData_wrapper endp
HidD_GetAttributes_wrapper proc
    jmp qword ptr [p_procs + 16]
HidD_GetAttributes_wrapper endp
HidD_GetConfiguration_wrapper proc
    jmp qword ptr [p_procs + 24]
HidD_GetConfiguration_wrapper endp
HidD_GetFeature_wrapper proc
    jmp qword ptr [p_procs + 32]
HidD_GetFeature_wrapper endp
HidD_GetHidGuid_wrapper proc
    jmp qword ptr [p_procs + 40]
HidD_GetHidGuid_wrapper endp
HidD_GetIndexedString_wrapper proc
    jmp qword ptr [p_procs + 48]
HidD_GetIndexedString_wrapper endp
HidD_GetInputReport_wrapper proc
    jmp qword ptr [p_procs + 56]
HidD_GetInputReport_wrapper endp
HidD_GetManufacturerString_wrapper proc
    jmp qword ptr [p_procs + 64]
HidD_GetManufacturerString_wrapper endp
HidD_GetMsGenreDescriptor_wrapper proc
    jmp qword ptr [p_procs + 72]
HidD_GetMsGenreDescriptor_wrapper endp
HidD_GetNumInputBuffers_wrapper proc
    jmp qword ptr [p_procs + 80]
HidD_GetNumInputBuffers_wrapper endp
HidD_GetPhysicalDescriptor_wrapper proc
    jmp qword ptr [p_procs + 88]
HidD_GetPhysicalDescriptor_wrapper endp
HidD_GetPreparsedData_wrapper proc
    jmp qword ptr [p_procs + 96]
HidD_GetPreparsedData_wrapper endp
HidD_GetProductString_wrapper proc
    jmp qword ptr [p_procs + 104]
HidD_GetProductString_wrapper endp
HidD_GetSerialNumberString_wrapper proc
    jmp qword ptr [p_procs + 112]
HidD_GetSerialNumberString_wrapper endp
HidD_Hello_wrapper proc
    jmp qword ptr [p_procs + 120]
HidD_Hello_wrapper endp
HidD_SetConfiguration_wrapper proc
    jmp qword ptr [p_procs + 128]
HidD_SetConfiguration_wrapper endp
HidD_SetFeature_wrapper proc
    jmp qword ptr [p_procs + 136]
HidD_SetFeature_wrapper endp
HidD_SetNumInputBuffers_wrapper proc
    jmp qword ptr [p_procs + 144]
HidD_SetNumInputBuffers_wrapper endp
HidD_SetOutputReport_wrapper proc
    jmp qword ptr [p_procs + 152]
HidD_SetOutputReport_wrapper endp
HidP_GetButtonArray_wrapper proc
    jmp qword ptr [p_procs + 160]
HidP_GetButtonArray_wrapper endp
HidP_GetButtonCaps_wrapper proc
    jmp qword ptr [p_procs + 168]
HidP_GetButtonCaps_wrapper endp
HidP_GetCaps_wrapper proc
    jmp qword ptr [p_procs + 176]
HidP_GetCaps_wrapper endp
HidP_GetData_wrapper proc
    jmp qword ptr [p_procs + 184]
HidP_GetData_wrapper endp
HidP_GetExtendedAttributes_wrapper proc
    jmp qword ptr [p_procs + 192]
HidP_GetExtendedAttributes_wrapper endp
HidP_GetLinkCollectionNodes_wrapper proc
    jmp qword ptr [p_procs + 200]
HidP_GetLinkCollectionNodes_wrapper endp
HidP_GetScaledUsageValue_wrapper proc
    jmp qword ptr [p_procs + 208]
HidP_GetScaledUsageValue_wrapper endp
HidP_GetSpecificButtonCaps_wrapper proc
    jmp qword ptr [p_procs + 216]
HidP_GetSpecificButtonCaps_wrapper endp
HidP_GetSpecificValueCaps_wrapper proc
    jmp qword ptr [p_procs + 224]
HidP_GetSpecificValueCaps_wrapper endp
HidP_GetUsageValue_wrapper proc
    jmp qword ptr [p_procs + 232]
HidP_GetUsageValue_wrapper endp
HidP_GetUsageValueArray_wrapper proc
    jmp qword ptr [p_procs + 240]
HidP_GetUsageValueArray_wrapper endp
HidP_GetUsages_wrapper proc
    jmp qword ptr [p_procs + 248]
HidP_GetUsages_wrapper endp
HidP_GetUsagesEx_wrapper proc
    jmp qword ptr [p_procs + 256]
HidP_GetUsagesEx_wrapper endp
HidP_GetValueCaps_wrapper proc
    jmp qword ptr [p_procs + 264]
HidP_GetValueCaps_wrapper endp
HidP_GetVersionInternal_wrapper proc
    jmp qword ptr [p_procs + 272]
HidP_GetVersionInternal_wrapper endp
HidP_InitializeReportForID_wrapper proc
    jmp qword ptr [p_procs + 280]
HidP_InitializeReportForID_wrapper endp
HidP_MaxDataListLength_wrapper proc
    jmp qword ptr [p_procs + 288]
HidP_MaxDataListLength_wrapper endp
HidP_MaxUsageListLength_wrapper proc
    jmp qword ptr [p_procs + 296]
HidP_MaxUsageListLength_wrapper endp
HidP_SetButtonArray_wrapper proc
    jmp qword ptr [p_procs + 304]
HidP_SetButtonArray_wrapper endp
HidP_SetData_wrapper proc
    jmp qword ptr [p_procs + 312]
HidP_SetData_wrapper endp
HidP_SetScaledUsageValue_wrapper proc
    jmp qword ptr [p_procs + 320]
HidP_SetScaledUsageValue_wrapper endp
HidP_SetUsageValue_wrapper proc
    jmp qword ptr [p_procs + 328]
HidP_SetUsageValue_wrapper endp
HidP_SetUsageValueArray_wrapper proc
    jmp qword ptr [p_procs + 336]
HidP_SetUsageValueArray_wrapper endp
HidP_SetUsages_wrapper proc
    jmp qword ptr [p_procs + 344]
HidP_SetUsages_wrapper endp
HidP_TranslateUsagesToI8042ScanCodes_wrapper proc
    jmp qword ptr [p_procs + 352]
HidP_TranslateUsagesToI8042ScanCodes_wrapper endp
HidP_UnsetUsages_wrapper proc
    jmp qword ptr [p_procs + 360]
HidP_UnsetUsages_wrapper endp
HidP_UsageListDifference_wrapper proc
    jmp qword ptr [p_procs + 368]
HidP_UsageListDifference_wrapper endp
end
