#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#include <windows.h>

#include "proxy.h"
#include "il2cpp_bridge.h"
#include "bridge_io.h"
#include "gameplay_tracker.h"

namespace {

DWORD WINAPI DelayedActivateThread(LPVOID) {
    Sleep(1800);
    dlcomp::SetMainTickActive(true);
    dlcomp::Log("DelayedActivateThread: main-thread companion loop enabled");
    return 0;
}

void OnIl2CppReady() {
    dlcomp::InitBridgeIO();
    HANDLE h = CreateThread(nullptr, 0, DelayedActivateThread, nullptr, 0, nullptr);
    if (h) CloseHandle(h);
}

void OnMainTick() {
    dlcomp::TickGameplayTracker();
}

} // namespace

BOOL APIENTRY DllMain(HMODULE hModule, DWORD ul_reason_for_call, LPVOID) {
    if (ul_reason_for_call == DLL_PROCESS_ATTACH) {
        DisableThreadLibraryCalls(hModule);
        SetupProxy();
        dlcomp::InitBridge(hModule, OnIl2CppReady, OnMainTick);
    } else if (ul_reason_for_call == DLL_PROCESS_DETACH) {
        dlcomp::ShutdownGameplayTracker();
        dlcomp::ShutdownBridgeIO();
        dlcomp::ShutdownBridge();
        CleanupProxy();
    }
    return TRUE;
}
