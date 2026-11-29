#include "gameplay_tracker.h"
#include "il2cpp_bridge.h"
#include "bridge_io.h"
#include "companion_ui.h"
#include "../third_party/minhook/include/MinHook.h"

#include <cmath>
#include <cstring>
#include <vector>
#include <deque>
#include <unordered_set>
#include <unordered_map>
#include <algorithm>
#include <cstdio>

namespace dlcomp {

namespace {

enum class RunPhase {
    Menu = 0,
    ReadyToStart,
    Playing,
    PostCrashModal,
    PostClearModal
};

struct BurstSegment {
    float startTime = 0.0f;
    float endTime = 0.0f;
    int clickCount = 0;
    bool handled = false;
};

struct StraightSegment {
    float startTime = 0.0f;
    float endTime = 0.0f;
    bool handled = false;
};

struct DiamondWatch {
    Il2CppObject* obj = nullptr;
    int index = 0;
    float diamTime = -1.0f;
    bool wasNear = false;
    bool handled = false;
    float minDist = 1e9f;
    float recedeTime = 0.0f;
};

struct CatalogStaticMeta {
    int totalDiamonds = 0;
    int clicks = 0;
    float durationSec = 0.0f;
};

struct ActivePercentCue {
    int percent = 0;
    std::string text;
    bool handled = false;
};

struct GuidePoint {
    int index = 0;
    float timeSec = 0.0f;
    Vector3 worldPos{ 0.f, 0.f, 0.f };
    float tapDistance = 1.0f;
    float segDirX = 0.0f;
    float segDirZ = 0.0f;
    bool hasSegDir = false;
    float segLenXZ = 0.0f;
    bool hasJumpBreak = false;
    float jumpGapDy = 0.0f;
    float jumpGapDist = 0.0f;
};

struct TurnTraceEntry {
    int seq = 0;
    int playbookStepIdx = -1;
    float actualTimeSec = 0.0f;
    float expectedTimeSec = -1.0f;
    float guideTimeSec = -1.0f;
    float guideDtMs = 0.0f;
    Vector3 pos{ 0.f, 0.f, 0.f };
    bool hasPos = false;
    int dir = 0;
    float heroSpeed = 0.0f;
    int guideIdx = -1;
    float lateralOffset = -1.0f;
    float alongOffset = 0.0f;
    bool matchedGuide = false;
    uint8_t execMode = 0; // 0=unscripted, 1=spatial_plane, 2=spatial_clamp, 3=time_no_guide, 4=time_coord_break
    float spatialDy = 0.0f;
    float spatialDistXZ = -1.0f;
    bool nearJumpBreak = false;
};

// Reflection handles
Il2CppClass* g_lvlCls = nullptr;
Il2CppClass* g_lvlDataCls = nullptr;
Il2CppClass* g_gcCls = nullptr;
Il2CppClass* g_playerContCls = nullptr;
Il2CppClass* g_lineContCls = nullptr;
Il2CppClass* g_lccCls = nullptr;
Il2CppClass* g_diamontBaseCls = nullptr;
Il2CppClass* g_diamontCls = nullptr;
Il2CppClass* g_heroCls = nullptr;
Il2CppClass* g_killHarCls = nullptr;
Il2CppClass* g_timeCls = nullptr;
Il2CppClass* g_resCls = nullptr;
Il2CppClass* g_objCls = nullptr;
Il2CppClass* g_compCls = nullptr;
Il2CppClass* g_goCls = nullptr;
Il2CppClass* g_trCls = nullptr;
Il2CppClass* g_rsCls = nullptr;
Il2CppClass* g_camCls = nullptr;
Il2CppClass* g_lightCls = nullptr;
Il2CppClass* g_behavCls = nullptr;

// LevelBase methods & fields
const MethodInfo* mLvlIsPlaying = nullptr;
const MethodInfo* mLvlCurTime = nullptr;
const MethodInfo* mLvlPercent = nullptr;
const MethodInfo* mLvlGetName = nullptr;
const MethodInfo* mLvlGetTitle = nullptr;
const MethodInfo* mLvlDiamonds = nullptr;
const MethodInfo* mLvlCrowns = nullptr;
const MethodInfo* mLvlGetData = nullptr;
const MethodInfo* mLvlHaracter = nullptr;
const MethodInfo* mLvlInvokeInput1 = nullptr;
const MethodInfo* mLvlInvokeInput3 = nullptr;
const MethodInfo* mLvlGetPauseStatus = nullptr;
const MethodInfo* mLvlIsInited = nullptr;
const MethodInfo* mLvlResLoaded = nullptr;
const MethodInfo* mLvlCanStart = nullptr;
const MethodInfo* mLvlFullTitle = nullptr;
const MethodInfo* mLvlRemixTitle = nullptr;
const MethodInfo* mLvlIsRemixOn = nullptr;
const MethodInfo* mLvlGetSavePoints = nullptr;
const MethodInfo* mLvlStartLevel = nullptr;
const MethodInfo* mLvlPauseLevel = nullptr;
const MethodInfo* mLvlResumeLevel = nullptr;
const MethodInfo* mLvlOnRevive = nullptr;
const MethodInfo* mLvlUnloadResources = nullptr;
const MethodInfo* mLvlOnUpdate = nullptr;
const MethodInfo* mLvlGetSpeed = nullptr;
bool g_lvlResumeTakesBool = false;
bool g_lvlResumeTakesFloat = false;
FieldInfo* fLvlDiamondsList = nullptr;
FieldInfo* fLvlPermHide = nullptr;

// LevelController / SavePoints / UI flow classes
Il2CppClass* g_levelsCtrlCls = nullptr;
Il2CppClass* g_savePtsCtrlCls = nullptr;
Il2CppClass* g_pauseBackCls = nullptr;
Il2CppClass* g_pickMenuCls = nullptr;
Il2CppClass* g_repeatBtnCls = nullptr;
Il2CppClass* g_unlockedPanelCls = nullptr;
const MethodInfo* mLcCurLevel = nullptr;
const MethodInfo* mLcSetCurLevel = nullptr;
const MethodInfo* mLvlLoadLevel = nullptr;
const MethodInfo* mLvlPreInit = nullptr;
const MethodInfo* mLvlInit = nullptr;
const MethodInfo* mPauseBack = nullptr;
const MethodInfo* mPickBack = nullptr;
const MethodInfo* mRepeatLvl = nullptr;
const MethodInfo* mUnlockedHome = nullptr;
FieldInfo* fSpList = nullptr;

// LevelData getters for level catalog
const MethodInfo* mLdUnlocked = nullptr;
const MethodInfo* mLdCompleted = nullptr;
const MethodInfo* mLdPerfect = nullptr;
const MethodInfo* mLdPercent = nullptr;
const MethodInfo* mLdDiamonds = nullptr;
const MethodInfo* mLdStars = nullptr;

// GameCharacter / PlayerContainer / LineContainer / Hero / KillHaracter / HintPath
const MethodInfo* mPcCurrent = nullptr;
const MethodInfo* mGcInstance = nullptr;
const MethodInfo* mGcDirection = nullptr;
const MethodInfo* mGcCurTime = nullptr;
const MethodInfo* mGcHeroSpeed = nullptr;
const MethodInfo* mGcHeroDist = nullptr;
FieldInfo* fGcLevel = nullptr;
FieldInfo* fGcHeroObj = nullptr;
FieldInfo* fGcLineCont = nullptr;
FieldInfo* fGcLineContAlt = nullptr;
FieldInfo* fGcTransform = nullptr;
const MethodInfo* mLineHeadPos = nullptr;

const MethodInfo* mHeroKilledBy = nullptr;
const MethodInfo* mHeroUsePhysics = nullptr;
const MethodInfo* mHeroVelocity = nullptr;
const MethodInfo* mHeroTouchingBg = nullptr;
const MethodInfo* mHeroGetTrans = nullptr;
FieldInfo* fHeroHead = nullptr;
FieldInfo* fKillSound = nullptr;

Il2CppClass* g_hintTapCls = nullptr;
Il2CppClass* g_hintLineCls = nullptr;
FieldInfo* fTapLvl = nullptr;
FieldInfo* fTapTrigTime = nullptr;
FieldInfo* fTapTrigDist = nullptr;
FieldInfo* fLineLvl = nullptr;
FieldInfo* fLineVisibleTime = nullptr;
FieldInfo* fLineEndTime = nullptr;
FieldInfo* fLineEndPos = nullptr;

// LineCustomizationController / Time / Resources / Transform / Diamont / Environment
const MethodInfo* mLccGetClicks = nullptr;
const MethodInfo* mTimeFrameCount = nullptr;
const MethodInfo* mTimeUnscaled = nullptr;
const MethodInfo* mTimeUnscaledDt = nullptr;
const MethodInfo* mTimeScale = nullptr;
const MethodInfo* mResFindAll = nullptr;
const MethodInfo* mObjGetName = nullptr;
const MethodInfo* mCompGetTr = nullptr;
const MethodInfo* mCompGetGo = nullptr;
const MethodInfo* mGoGetComp = nullptr;
const MethodInfo* mGoActiveInHier = nullptr;
const MethodInfo* mTrGetPos = nullptr;
const MethodInfo* mTrGetEuler = nullptr;
const MethodInfo* mTrGetParent = nullptr;
const MethodInfo* mDbIsCollected = nullptr;
const MethodInfo* mDiamTime = nullptr;
FieldInfo* fDiamEnabled = nullptr;

const MethodInfo* mCamMain = nullptr;
const MethodInfo* mCamBgColor = nullptr;
const MethodInfo* mRsAmbient = nullptr;
const MethodInfo* mRsFog = nullptr;
const MethodInfo* mRsFogColor = nullptr;
const MethodInfo* mLightGetColor = nullptr;
const MethodInfo* mLightGetIntensity = nullptr;
const MethodInfo* mLightGetType = nullptr;
const MethodInfo* mLightGetRange = nullptr;
const MethodInfo* mBehavEnabled = nullptr;
const MethodInfo* mGcOnClicked = nullptr;

// MinHook originals & pending hook notifications
using FnVoid0 = void(*)(Il2CppObject*, const MethodInfo*);
using FnVoid1 = void(*)(Il2CppObject*, uintptr_t, const MethodInfo*);
using FnVoid1Bool = void(*)(Il2CppObject*, bool, const MethodInfo*);
using FnVoid3Input = void(*)(Il2CppObject*, uintptr_t, float, bool, const MethodInfo*);
using FnLvlOnUpdate = void(*)(Il2CppObject*, float, float, float, const MethodInfo*);

FnVoid0 g_origStartLevel = nullptr;
FnVoid0 g_origCompleteLevel = nullptr;
FnVoid0 g_origExitLevel = nullptr;
FnVoid0 g_origOnRevive = nullptr;
FnVoid1 g_origHeroKilled = nullptr;
FnVoid1 g_origDiamontCollected = nullptr;
FnVoid1 g_origStarReached = nullptr;
FnVoid0 g_origGcOnClicked = nullptr;
FnVoid1Bool g_origInvokeInput1 = nullptr;
FnVoid3Input g_origInvokeInput3 = nullptr;
FnLvlOnUpdate g_origLvlOnUpdate = nullptr;
FnVoid1 g_origLoadLevel = nullptr;
FnVoid0 g_origLvlInit = nullptr;
FnVoid0 g_origUnloadResources = nullptr;
FnVoid0 g_origPauseBack = nullptr;
FnVoid0 g_origPickBack = nullptr;
FnVoid0 g_origRepeatLvl = nullptr;
FnVoid0 g_origUnlockedHome = nullptr;

volatile LONG g_mhInited = 0;
Il2CppObject* g_hookStartLvl = nullptr;
Il2CppObject* g_hookCompleteLvl = nullptr;
int g_hookCompleteCrowns = 0;
int g_hookCompleteDiamonds = 0;
int g_hookCompletePercent = 100;
Il2CppObject* g_hookExitLvl = nullptr;
Il2CppObject* g_hookReviveLvl = nullptr;
Il2CppObject* g_hookCrashLvl = nullptr;
Il2CppObject* g_hookCrashHero = nullptr;
Il2CppObject* g_hookDiamondLvl = nullptr;
Il2CppObject* g_hookCrownLvl = nullptr;
int g_hookCrownArg = 0;
volatile LONG g_hookClickPulse = 0;
Il2CppObject* g_hookLoadLvl = nullptr;
Il2CppObject* g_hookInitLvl = nullptr;
Il2CppObject* g_hookUnloadLvl = nullptr;
bool g_hookMenuBackFired = false;
bool g_hookRepeatFired = false;

// Frame & run state
int g_lastFrameCount = -1;
bool g_trackerReady = false;
bool g_welcomeShown = false;
float g_welcomeAtUnscaled = -1.0f;

RunPhase g_phase = RunPhase::Menu;
Il2CppObject* g_activeLevel = nullptr;
std::string g_lvlKey;
std::string g_lvlTitle;
std::string g_lvlRemixTitle;
bool g_lvlIsRemixOn = false;

float g_nullLvlGraceTimer = 0.0f;
bool g_runCrashEmitted = false;
bool g_runClearEmitted = false;
bool g_finishingClearWait = false;
float g_finishCrossedAt = -100.0f;
float g_crashUnscaledTime = -100.0f;
bool g_sawNotPlayingAfterCrash = false;
float g_clearUnscaledTime = -100.0f;
bool g_sawNotPlayingAfterClear = false;
int g_attemptsInLevel = 0;
int g_revivesInLevel = 0;
float g_lastStatePublishUnscaled = -10.0f;
float g_revivedHoldoffUntil = -1.0f;
float g_reviveSyncUntil = -1.0f;
float g_lastDiamondMsgTime = -100.0f;
bool g_catalogSent = false;
std::unordered_map<std::string, CatalogStaticMeta> g_catalogCache;
bool g_prevHeadValid = false;
Vector3 g_prevHeadWorld{ 0.f, 0.f, 0.f };
float g_prevLvlTime = 0.0f;
int g_prevPercent = 0;
int g_prevDiamonds = 0;
int g_prevCrowns = 0;
unsigned int g_collectedStarMask = 0;
int g_liveRunCrowns = 0;
int g_prevDirection = -999;
float g_lastWarningTime = -100.0f;
float g_diamondRescanTimer = 0.0f;
float g_moodHappyUntil = -1.0f;
float g_moodFocusUntil = -1.0f;

std::vector<float> g_clickTimes;
std::vector<float> g_checkpoints;
std::vector<BurstSegment> g_bursts;
std::vector<StraightSegment> g_straights;
std::vector<DiamondWatch> g_diamonds;
std::vector<ActivePercentCue> g_percentCues;
std::deque<float> g_recentClickUnscaled;

// Keyboard edge detect for F7 / F8 / F9 / F10
bool g_prevF7 = false;
bool g_prevF8 = false;
bool g_prevF9 = false;
bool g_prevF10 = false;

// Phase 3/4 Autopilot state, playbook script & scene FX sampling
std::string g_effectivePlayMode = "companion";
bool g_modeLockedInRun = false;
bool g_isPausedCached = false;
bool g_autopilotInjectingInput = false;
bool g_autopilotAllowStartOnce = false;
volatile LONG g_blockedManualPulses = 0;
volatile LONG g_blockedPreStartPulses = 0;
float g_blockedInputNoticeAt = -10.0f;
float g_preStartNoticeAt = -10.0f;

PlaybookScriptState g_execScript;
bool g_scriptReadyForLvl = false;
uint64_t g_lastNotifiedScriptSeq = 0;
uint64_t g_autoStartedForVersion = 0;
bool g_autoStartArmedForRevive = false;
bool g_autoStartArmedForRetry = false;
Il2CppObject* g_apBoundLevel = nullptr;
size_t g_apNextClickIdx = 0;
float g_apLastLevelTime = -1.0f;
int g_apTriggeredCount = 0;
bool g_apInsideOnUpdate = false;
int g_apLastOnUpdateFrame = -1;
float g_apLastOnUpdateUnscaled = -10.0f;
bool g_pendingRetryInPostCrash = false;
Il2CppObject* g_cachedGc = nullptr;

// Phase 5 Guidance path, level speed scaling, and turn drift trace
float g_levelSpeed = 1.0f;
std::vector<GuidePoint> g_guidePoints;
size_t g_guideLineCount = 0;
size_t g_apGuideCursor = 0;
std::vector<TurnTraceEntry> g_turnTrace;
float g_lastTurnTrackTime = -1.0f;
int g_lastTurnFrame = -1;
float g_lastSegSampleTime = -1.0f;
float g_segMaxDrift = 0.0f;
float g_segMaxDriftTime = 0.0f;
bool g_apInvoke3FallbackLogged = false;
struct ExitedLevelGuard {
    float exitedAt = 0.0f;
    bool sawInactiveOrUnloaded = false;
};
std::unordered_map<Il2CppObject*, ExitedLevelGuard> g_exitedLevels;
Il2CppObject* g_justExitedLvlThisTick = nullptr;

Il2CppObject* g_cachedDirLight = nullptr;
std::vector<Il2CppObject*> g_sceneLights;
float g_lastLightScanUnscaled = -10.0f;
float g_lastEnvBrightness = 1.0f;

Il2CppObject* InvokeSafe(const MethodInfo* m, Il2CppObject* inst, void** args) {
    if (!m || !Api().runtime_invoke) return nullptr;
    Il2CppException* exc = nullptr;
    return Api().runtime_invoke(m, inst, args, &exc);
}

bool GetBoolProp(const MethodInfo* m, Il2CppObject* inst, bool def = false) {
    if (!m) return def;
    if (Il2CppObject* r = InvokeSafe(m, inst, nullptr)) {
        return *reinterpret_cast<bool*>(Api().object_unbox(r));
    }
    return def;
}

float GetFloatProp(const MethodInfo* m, Il2CppObject* inst, float def = 0.0f) {
    if (!m) return def;
    if (Il2CppObject* r = InvokeSafe(m, inst, nullptr)) {
        return *reinterpret_cast<float*>(Api().object_unbox(r));
    }
    return def;
}

int GetIntProp(const MethodInfo* m, Il2CppObject* inst, int def = 0) {
    if (!m) return def;
    if (Il2CppObject* r = InvokeSafe(m, inst, nullptr)) {
        return *reinterpret_cast<int*>(Api().object_unbox(r));
    }
    return def;
}

Color GetColorProp(const MethodInfo* m, Il2CppObject* inst, Color def = { 1.f, 1.f, 1.f, 1.f }) {
    if (!m) return def;
    if (Il2CppObject* r = InvokeSafe(m, inst, nullptr)) {
        return *reinterpret_cast<Color*>(Api().object_unbox(r));
    }
    return def;
}

Vector3 GetVec3Prop(const MethodInfo* m, Il2CppObject* inst, Vector3 def = { 0.f, 0.f, 0.f }) {
    if (!m) return def;
    if (Il2CppObject* r = InvokeSafe(m, inst, nullptr)) {
        return *reinterpret_cast<Vector3*>(Api().object_unbox(r));
    }
    return def;
}

bool ShouldBlockManualTurnInput(Il2CppObject* lvlObj) {
    if (g_autopilotInjectingInput) return false;
    if (g_effectivePlayMode != "autopilot") return false;
    if (g_phase != RunPhase::Playing) return false;
    Il2CppObject* lvl = IsUnityObjectAlive(lvlObj) ? lvlObj : g_activeLevel;
    if (!IsUnityObjectAlive(lvl)) return false;
    if (mLvlIsPlaying && !GetBoolProp(mLvlIsPlaying, lvl, false)) return false;
    if (mLvlGetPauseStatus && GetBoolProp(mLvlGetPauseStatus, lvl, false)) return false;
    if (mTimeScale && GetFloatProp(mTimeScale, nullptr, 1.0f) <= 0.05f) return false;
    return true;
}

bool ShouldBlockPreStart(Il2CppObject* lvlObj) {
    if (g_autopilotAllowStartOnce || g_autopilotInjectingInput) return false;
    if (g_effectivePlayMode != "autopilot") return false;
    if (!IsWsBridgeConnected()) return false;
    if (g_phase == RunPhase::Playing) return false;
    Il2CppObject* target = IsUnityObjectAlive(lvlObj) ? lvlObj : g_activeLevel;
    if (!IsUnityObjectAlive(target) || target != g_activeLevel) return false;
    return !g_scriptReadyForLvl;
}

// --- MinHook Detours ---
void Hook_StartLevel(Il2CppObject* self, const MethodInfo* method) {
    if (ShouldBlockPreStart(self)) {
        InterlockedIncrement(&g_blockedPreStartPulses);
        return;
    }
    g_hookStartLvl = self;
    if (g_origStartLevel) g_origStartLevel(self, method);
}

void Hook_CompleteLevel(Il2CppObject* self, const MethodInfo* method) {
    // Read net run crowns & diamonds BEFORE CompleteLevel clears the active-run flag
    g_hookCompleteCrowns = mLvlCrowns ? GetIntProp(mLvlCrowns, self, 0) : 0;
    g_hookCompleteDiamonds = mLvlDiamonds ? GetIntProp(mLvlDiamonds, self, 0) : 0;
    g_hookCompletePercent = mLvlPercent ? std::clamp(GetIntProp(mLvlPercent, self, 100), 0, 100) : 100;
    g_hookCompleteLvl = self;
    if (g_origCompleteLevel) g_origCompleteLevel(self, method);
}

void Hook_ExitLevel(Il2CppObject* self, const MethodInfo* method) {
    g_hookExitLvl = self;
    if (g_origExitLevel) g_origExitLevel(self, method);
}

void Hook_OnRevive(Il2CppObject* self, const MethodInfo* method) {
    g_hookReviveLvl = self;
    if (g_origOnRevive) g_origOnRevive(self, method);
}

void Hook_HeroKilled(Il2CppObject* self, uintptr_t arg1, const MethodInfo* method) {
    g_hookCrashLvl = self;
    g_hookCrashHero = reinterpret_cast<Il2CppObject*>(arg1);
    if (g_origHeroKilled) g_origHeroKilled(self, arg1, method);
}

void Hook_DiamontCollected(Il2CppObject* self, uintptr_t arg1, const MethodInfo* method) {
    g_hookDiamondLvl = self;
    if (g_origDiamontCollected) g_origDiamontCollected(self, arg1, method);
}

void Hook_StarReached(Il2CppObject* self, uintptr_t arg1, const MethodInfo* method) {
    g_hookCrownLvl = self;
    g_hookCrownArg = static_cast<int>(arg1);
    if (g_origStarReached) g_origStarReached(self, arg1, method);
}

bool RunAutopilotTickFromOnUpdate(Il2CppObject* lvl, float rawDt);

void Hook_GcOnClicked(Il2CppObject* self, const MethodInfo* method) {
    if (ShouldBlockManualTurnInput(nullptr)) {
        InterlockedIncrement(&g_blockedManualPulses);
        return;
    }
    if (ShouldBlockPreStart(nullptr)) {
        InterlockedIncrement(&g_blockedPreStartPulses);
        return;
    }
    InterlockedIncrement(&g_hookClickPulse);
    if (g_origGcOnClicked) g_origGcOnClicked(self, method);
}

void Hook_InvokeInput1(Il2CppObject* self, bool isDown, const MethodInfo* method) {
    if (ShouldBlockManualTurnInput(self)) {
        InterlockedIncrement(&g_blockedManualPulses);
        return;
    }
    if (ShouldBlockPreStart(self)) {
        InterlockedIncrement(&g_blockedPreStartPulses);
        return;
    }
    if (g_origInvokeInput1) g_origInvokeInput1(self, isDown, method);
}

void Hook_InvokeInput3(Il2CppObject* self, uintptr_t arg1, float timeArg, bool isDown, const MethodInfo* method) {
    if (ShouldBlockManualTurnInput(self)) {
        InterlockedIncrement(&g_blockedManualPulses);
        return;
    }
    if (ShouldBlockPreStart(self)) {
        InterlockedIncrement(&g_blockedPreStartPulses);
        return;
    }
    InterlockedIncrement(&g_hookClickPulse);
    if (g_origInvokeInput3) g_origInvokeInput3(self, arg1, timeArg, isDown, method);
}

void Hook_LvlOnUpdate(Il2CppObject* self, float a0, float a1, float a2, const MethodInfo* method) {
    if (!g_apInsideOnUpdate && self && self == g_activeLevel &&
        g_effectivePlayMode == "autopilot" && g_phase == RunPhase::Playing &&
        !g_finishingClearWait && !g_isPausedCached) {
        g_apInsideOnUpdate = true;
        RunAutopilotTickFromOnUpdate(self, a0);
        g_apInsideOnUpdate = false;
    }
    if (g_origLvlOnUpdate) g_origLvlOnUpdate(self, a0, a1, a2, method);
}

void Hook_LoadLevel(Il2CppObject* self, uintptr_t arg1, const MethodInfo* method) {
    g_hookLoadLvl = self;
    if (g_origLoadLevel) g_origLoadLevel(self, arg1, method);
}

void Hook_LvlInit(Il2CppObject* self, const MethodInfo* method) {
    g_hookInitLvl = self;
    if (g_origLvlInit) g_origLvlInit(self, method);
}

void Hook_UnloadResources(Il2CppObject* self, const MethodInfo* method) {
    g_hookUnloadLvl = self;
    if (g_origUnloadResources) g_origUnloadResources(self, method);
}

void Hook_PauseBack(Il2CppObject* self, const MethodInfo* method) {
    g_hookMenuBackFired = true;
    if (g_origPauseBack) g_origPauseBack(self, method);
}

void Hook_PickBack(Il2CppObject* self, const MethodInfo* method) {
    g_hookMenuBackFired = true;
    if (g_origPickBack) g_origPickBack(self, method);
}

void Hook_RepeatLvl(Il2CppObject* self, const MethodInfo* method) {
    g_hookRepeatFired = true;
    if (g_origRepeatLvl) g_origRepeatLvl(self, method);
}

void Hook_UnlockedHome(Il2CppObject* self, const MethodInfo* method) {
    g_hookMenuBackFired = true;
    if (g_origUnlockedHome) g_origUnlockedHome(self, method);
}

bool TryInstallHooks() {
    if (MH_Initialize() != MH_OK) {
        Log("gameplay_tracker: MH_Initialize failed");
        return false;
    }
    InterlockedExchange(&g_mhInited, 1);
    std::unordered_set<void*> hookedAddrs;

    auto addHook = [&](const char* label, const MethodInfo* m, void* detour, void** orig) {
        if (!m) return;
        void* target = GetMethodPtr(m);
        if (!target || hookedAddrs.count(target)) return;
        MH_STATUS st = MH_CreateHook(target, detour, orig);
        if (st != MH_OK) {
            Log("gameplay_tracker: MH_CreateHook('%s') failed: %s", label, MH_StatusToString(st));
            return;
        }
        hookedAddrs.insert(target);
        Log("gameplay_tracker: hooked '%s' @ %p", label, target);
    };

    addHook("LevelBase.StartLevel", mLvlStartLevel, &Hook_StartLevel, reinterpret_cast<void**>(&g_origStartLevel));
    addHook("LevelBase.CompleteLevel", FindMethodUp(g_lvlCls, "CompleteLevel", 0), &Hook_CompleteLevel, reinterpret_cast<void**>(&g_origCompleteLevel));
    addHook("LevelBase.ExitLevel", FindMethodUp(g_lvlCls, "ExitLevel", 0), &Hook_ExitLevel, reinterpret_cast<void**>(&g_origExitLevel));
    addHook("LevelBase.OnRevive", mLvlOnRevive, &Hook_OnRevive, reinterpret_cast<void**>(&g_origOnRevive));
    addHook("LevelBase.HeroKilled", FindMethodUp(g_lvlCls, "HeroKilled", 1), &Hook_HeroKilled, reinterpret_cast<void**>(&g_origHeroKilled));
    addHook("LevelBase.DiamontCollected", FindMethodUp(g_lvlCls, "DiamontCollected", 1), &Hook_DiamontCollected, reinterpret_cast<void**>(&g_origDiamontCollected));
    addHook("LevelBase.StarReached", FindMethodUp(g_lvlCls, "StarReached", 1), &Hook_StarReached, reinterpret_cast<void**>(&g_origStarReached));
    addHook("GameCharacter.OnClicked", mGcOnClicked, &Hook_GcOnClicked, reinterpret_cast<void**>(&g_origGcOnClicked));
    addHook("LevelBase.InvokeInput(1)", mLvlInvokeInput1, &Hook_InvokeInput1, reinterpret_cast<void**>(&g_origInvokeInput1));
    addHook("LevelBase.InvokeInput(3)", mLvlInvokeInput3, &Hook_InvokeInput3, reinterpret_cast<void**>(&g_origInvokeInput3));
    addHook("LevelBase.OnUpdate(3)", mLvlOnUpdate, &Hook_LvlOnUpdate, reinterpret_cast<void**>(&g_origLvlOnUpdate));
    addHook("LevelBase.LoadLevel", mLvlLoadLevel, &Hook_LoadLevel, reinterpret_cast<void**>(&g_origLoadLevel));
    addHook("LevelBase.Init", mLvlInit, &Hook_LvlInit, reinterpret_cast<void**>(&g_origLvlInit));
    addHook("LevelBase.UnloadResources", mLvlUnloadResources, &Hook_UnloadResources, reinterpret_cast<void**>(&g_origUnloadResources));
    addHook("PausePanelBackButton.BackToMenu", mPauseBack, &Hook_PauseBack, reinterpret_cast<void**>(&g_origPauseBack));
    addHook("LevelPickMenuButton.BackToMenu", mPickBack, &Hook_PickBack, reinterpret_cast<void**>(&g_origPickBack));
    addHook("RepeatLevelButton.RepeatLevel", mRepeatLvl, &Hook_RepeatLvl, reinterpret_cast<void**>(&g_origRepeatLvl));
    addHook("NewLevelUnlockedPanel.HomeButtonPressed", mUnlockedHome, &Hook_UnlockedHome, reinterpret_cast<void**>(&g_origUnlockedHome));

    MH_STATUS est = MH_EnableHook(MH_ALL_HOOKS);
    Log("gameplay_tracker: MH_EnableHook(ALL) -> %s", MH_StatusToString(est));
    return est == MH_OK;
}

bool CacheReflection() {
    const Il2CppImage* core = FindAssemblyImage("UnityEngine.CoreModule.dll");
    const Il2CppImage* acs = FindAssemblyImage("Assembly-CSharp.dll");
    if (!core || !acs) return false;

    g_lvlCls = Api().class_from_name(acs, "DancingLine.Level", "LevelBase");
    g_lvlDataCls = Api().class_from_name(acs, "DancingLine", "LevelData");
    g_gcCls = Api().class_from_name(acs, "DancingLine.Character", "GameCharacter");
    g_playerContCls = Api().class_from_name(acs, "", "PlayerContainer");
    g_lineContCls = Api().class_from_name(acs, "DancingLine.Character", "LineContainer");
    g_lccCls = Api().class_from_name(acs, "DancingLine.Character.Customization", "LineCustomizationController");
    g_diamontBaseCls = Api().class_from_name(acs, "DancingLine.Level", "DiamontBase");
    g_diamontCls = Api().class_from_name(acs, "DancingLine.Level", "Diamont");
    g_heroCls = Api().class_from_name(acs, "DancingLine.Character", "Hero");
    g_killHarCls = Api().class_from_name(acs, "DancingLine", "KillHaracter");

    g_levelsCtrlCls = Api().class_from_name(acs, "DancingLine", "LevelsController");
    g_savePtsCtrlCls = Api().class_from_name(acs, "", "SavePointsController");
    g_pauseBackCls = Api().class_from_name(acs, "DancingLine.UI", "PausePanelBackButton");
    g_pickMenuCls = Api().class_from_name(acs, "DancingLine.UI", "LevelPickMenuButton");
    g_repeatBtnCls = Api().class_from_name(acs, "DancingLine.UI", "RepeatLevelButton");
    g_unlockedPanelCls = Api().class_from_name(acs, "DancingLine.UI", "NewLevelUnlockedPanel");

    g_timeCls = Api().class_from_name(core, "UnityEngine", "Time");
    g_resCls = Api().class_from_name(core, "UnityEngine", "Resources");
    g_objCls = Api().class_from_name(core, "UnityEngine", "Object");
    g_compCls = Api().class_from_name(core, "UnityEngine", "Component");
    g_goCls = Api().class_from_name(core, "UnityEngine", "GameObject");
    g_trCls = Api().class_from_name(core, "UnityEngine", "Transform");
    g_rsCls = Api().class_from_name(core, "UnityEngine", "RenderSettings");
    g_camCls = Api().class_from_name(core, "UnityEngine", "Camera");
    g_lightCls = Api().class_from_name(core, "UnityEngine", "Light");
    g_behavCls = Api().class_from_name(core, "UnityEngine", "Behaviour");

    if (!g_lvlCls || !g_gcCls || !g_timeCls || !g_trCls || !g_compCls) return false;

    auto findOwn = [](Il2CppClass* cls, const char* name, int argc) -> const MethodInfo* {
        return (cls && Api().class_get_method_from_name) ? Api().class_get_method_from_name(cls, name, argc) : nullptr;
    };

    mLvlIsPlaying = FindMethodUp(g_lvlCls, "get_IsPlaying", 0);
    mLvlCurTime = FindMethodUp(g_lvlCls, "get_CurrentTime", 0);
    mLvlPercent = FindMethodUp(g_lvlCls, "GetActualPercent", 0);
    if (!mLvlPercent) mLvlPercent = FindMethodUp(g_lvlCls, "get_Percent", 0);
    mLvlGetName = FindMethodUp(g_lvlCls, "GetName", 0);
    mLvlGetTitle = FindMethodUp(g_lvlCls, "GetTitle", 0);
    mLvlDiamonds = FindMethodUp(g_lvlCls, "get_CurrentDiamontsCollected", 0);
    mLvlCrowns = FindMethodUp(g_lvlCls, "get_CurrentRunStarsCollected", 0);
    mLvlGetData = FindMethodUp(g_lvlCls, "get_LevelData", 0);
    mLvlHaracter = FindMethodUp(g_lvlCls, "get_Haracter", 0);
    mLvlInvokeInput1 = FindMethodExact(g_lvlCls, "InvokeInput", { "System.Boolean" });
    if (!mLvlInvokeInput1) mLvlInvokeInput1 = FindMethodUp(g_lvlCls, "InvokeInput", 1);
    mLvlGetPauseStatus = FindMethodUp(g_lvlCls, "GetPauseStatus", 0);

    mLvlIsInited = FindMethodUp(g_lvlCls, "get_IsInited", 0);
    mLvlResLoaded = FindMethodUp(g_lvlCls, "get_AreResourcesLoaded", 0);
    mLvlCanStart = FindMethodUp(g_lvlCls, "get_CanStart", 0);
    mLvlFullTitle = FindMethodUp(g_lvlCls, "get_LevelFullTitle", 0);
    mLvlRemixTitle = FindMethodUp(g_lvlCls, "get_RemixTitle", 0);
    mLvlIsRemixOn = FindMethodUp(g_lvlCls, "get_IsRemixOn", 0);
    mLvlGetSavePoints = FindMethodUp(g_lvlCls, "get_SavePoints", 0);
    mLvlStartLevel = FindMethodUp(g_lvlCls, "StartLevel", 0);
    mLvlPauseLevel = findOwn(g_lvlCls, "PauseLevel", 0);
    mLvlResumeLevel = findOwn(g_lvlCls, "ResumeLevel", 1);
    if (mLvlResumeLevel && Api().method_get_param && Api().type_get_name) {
        if (const Il2CppType* rp0 = Api().method_get_param(mLvlResumeLevel, 0)) {
            if (char* rname = Api().type_get_name(rp0)) {
                g_lvlResumeTakesBool = (strstr(rname, "Boolean") != nullptr);
                g_lvlResumeTakesFloat = (strstr(rname, "Single") != nullptr);
                Log("gameplay_tracker: LevelBase.ResumeLevel param0=%s", rname);
                if (Api().free_mem) Api().free_mem(rname);
            }
        }
    }
    mLvlOnRevive = FindMethodUp(g_lvlCls, "OnRevive", 0);
    mLvlUnloadResources = findOwn(g_lvlCls, "UnloadResources", 0);
    mLvlLoadLevel = findOwn(g_lvlCls, "LoadLevel", 1);
    mLvlInit = findOwn(g_lvlCls, "Init", 0);
    mLvlOnUpdate = FindMethodExact(g_lvlCls, "OnUpdate", { "System.Single", "System.Single", "System.Single" });
    if (!mLvlOnUpdate) mLvlOnUpdate = FindMethodUp(g_lvlCls, "OnUpdate", 3);
    mLvlGetSpeed = FindMethodUp(g_lvlCls, "get_LevelSpeed", 0);

    // Match 3-arg InvokeInput(_, float, bool) rigorously before hooking
    if (Api().class_get_methods && Api().method_get_name && Api().method_get_param_count && Api().method_get_param && Api().type_get_name) {
        void* iter = nullptr;
        while (const MethodInfo* m = Api().class_get_methods(g_lvlCls, &iter)) {
            const char* mname = Api().method_get_name(m);
            if (!mname || strcmp(mname, "InvokeInput") != 0) continue;
            if (Api().method_get_param_count(m) != 3) continue;
            const Il2CppType* p1 = Api().method_get_param(m, 1);
            const Il2CppType* p2 = Api().method_get_param(m, 2);
            char* n1 = p1 ? Api().type_get_name(p1) : nullptr;
            char* n2 = p2 ? Api().type_get_name(p2) : nullptr;
            bool okSig = (n1 && strstr(n1, "Single") != nullptr) && (n2 && strstr(n2, "Boolean") != nullptr);
            if (n1 && Api().free_mem) Api().free_mem(n1);
            if (n2 && Api().free_mem) Api().free_mem(n2);
            if (okSig) {
                mLvlInvokeInput3 = m;
                break;
            }
        }
    }

    fLvlDiamondsList = FindFieldUp(g_lvlCls, "nyr");
    if (!fLvlDiamondsList) fLvlDiamondsList = FindFieldByTypeContains(g_lvlCls, "DiamontBase");
    fLvlPermHide = FindFieldUp(g_lvlCls, "PermanentHide");

    if (g_lvlDataCls) {
        mLdUnlocked = FindMethodUp(g_lvlDataCls, "get_IsUnlocked", 0);
        mLdCompleted = FindMethodUp(g_lvlDataCls, "get_IsCompleted", 0);
        mLdPerfect = FindMethodUp(g_lvlDataCls, "get_Perfect", 0);
        mLdPercent = FindMethodUp(g_lvlDataCls, "get_Percent", 0);
        mLdDiamonds = FindMethodUp(g_lvlDataCls, "get_DiamontsCollected", 0);
        mLdStars = FindMethodUp(g_lvlDataCls, "get_StarsCollected", 0);
    }

    mPcCurrent = g_playerContCls ? FindMethodUp(g_playerContCls, "get_Current", 0) : nullptr;
    mGcInstance = FindMethodUp(g_gcCls, "get_Instance", 0);
    mGcDirection = FindMethodUp(g_gcCls, "get_direction", 0);
    mGcCurTime = FindMethodUp(g_gcCls, "get_CurrentTime", 0);
    mGcHeroSpeed = FindMethodUp(g_gcCls, "get_HeroSpeed", 0);
    mGcHeroDist = FindMethodUp(g_gcCls, "get_HeroDistance", 0);
    fGcLevel = FindFieldUp(g_gcCls, "nex");
    if (!fGcLevel) fGcLevel = FindFieldByTypeContains(g_gcCls, "LevelBase");
    fGcHeroObj = FindFieldUp(g_gcCls, "HeroObject");
    if (!fGcHeroObj) fGcHeroObj = FindFieldByTypeContains(g_gcCls, "Hero");
    fGcLineCont = FindFieldUp(g_gcCls, "nfn");
    if (!fGcLineCont) fGcLineCont = FindFieldByTypeContains(g_gcCls, "LineContainer");
    fGcLineContAlt = FindFieldUp(g_gcCls, "nfo");
    fGcTransform = FindFieldUp(g_gcCls, "nga");
    mLineHeadPos = g_lineContCls ? FindMethodUp(g_lineContCls, "HeadPosition", 0) : nullptr;

    mHeroKilledBy = g_heroCls ? FindMethodUp(g_heroCls, "get_KilledBy", 0) : nullptr;
    mHeroUsePhysics = g_heroCls ? FindMethodUp(g_heroCls, "get_UsePhysics", 0) : nullptr;
    mHeroVelocity = g_heroCls ? FindMethodUp(g_heroCls, "get_Velocity", 0) : nullptr;
    mHeroTouchingBg = g_heroCls ? FindMethodUp(g_heroCls, "get_IsTouchingBackground", 0) : nullptr;
    mHeroGetTrans = g_heroCls ? FindMethodUp(g_heroCls, "get_Trans", 0) : nullptr;
    fHeroHead = g_heroCls ? FindFieldUp(g_heroCls, "Head") : nullptr;
    fKillSound = g_killHarCls ? FindFieldUp(g_killHarCls, "KillSound") : nullptr;

    g_hintTapCls = Api().class_from_name(acs, "DancingLine.Level.HintPath", "HintTapField");
    g_hintLineCls = Api().class_from_name(acs, "DancingLine.Level.HintPath", "HintLine");
    if (g_hintTapCls) {
        fTapLvl = FindFieldByTypeContains(g_hintTapCls, "LevelBase");
        fTapTrigTime = FindFieldUp(g_hintTapCls, "triggerTime");
        fTapTrigDist = FindFieldUp(g_hintTapCls, "triggerTapDistance");
    }
    if (g_hintLineCls) {
        fLineLvl = FindFieldByTypeContains(g_hintLineCls, "LevelBase");
        fLineVisibleTime = FindFieldUp(g_hintLineCls, "visibleTime");
        fLineEndTime = FindFieldUp(g_hintLineCls, "EndPosTime");
        fLineEndPos = FindFieldUp(g_hintLineCls, "endPos");
    }

    mLccGetClicks = g_lccCls ? FindMethodUp(g_lccCls, "GetLevelClickTimes", 1) : nullptr;
    mTimeFrameCount = FindMethodUp(g_timeCls, "get_frameCount", 0);
    mTimeUnscaled = FindMethodUp(g_timeCls, "get_unscaledTime", 0);
    mTimeUnscaledDt = FindMethodUp(g_timeCls, "get_unscaledDeltaTime", 0);
    mTimeScale = FindMethodUp(g_timeCls, "get_timeScale", 0);
    mResFindAll = g_resCls ? FindMethodUp(g_resCls, "FindObjectsOfTypeAll", 1) : nullptr;
    mObjGetName = g_objCls ? FindMethodUp(g_objCls, "get_name", 0) : FindMethodUp(g_goCls, "get_name", 0);
    mCompGetTr = FindMethodUp(g_compCls, "get_transform", 0);
    mCompGetGo = FindMethodUp(g_compCls, "get_gameObject", 0);
    mGoGetComp = g_goCls ? FindMethodExact(g_goCls, "GetComponent", { "System.Type" }) : nullptr;
    mGoActiveInHier = g_goCls ? FindMethodUp(g_goCls, "get_activeInHierarchy", 0) : nullptr;
    mTrGetPos = FindMethodUp(g_trCls, "get_position", 0);
    mTrGetEuler = FindMethodUp(g_trCls, "get_eulerAngles", 0);
    mTrGetParent = FindMethodUp(g_trCls, "get_parent", 0);
    mDbIsCollected = g_diamontBaseCls ? FindMethodUp(g_diamontBaseCls, "get_IsCollected", 0) : nullptr;
    mDiamTime = g_diamontCls ? FindMethodUp(g_diamontCls, "get_DiamontTime", 0) : nullptr;
    fDiamEnabled = g_diamontCls ? FindFieldUp(g_diamontCls, "isEnabled") : nullptr;

    mCamMain = g_camCls ? FindMethodUp(g_camCls, "get_main", 0) : nullptr;
    mCamBgColor = g_camCls ? FindMethodUp(g_camCls, "get_backgroundColor", 0) : nullptr;
    mRsAmbient = g_rsCls ? FindMethodUp(g_rsCls, "get_ambientLight", 0) : nullptr;
    mRsFog = g_rsCls ? FindMethodUp(g_rsCls, "get_fog", 0) : nullptr;
    mRsFogColor = g_rsCls ? FindMethodUp(g_rsCls, "get_fogColor", 0) : nullptr;
    mLightGetColor = g_lightCls ? FindMethodUp(g_lightCls, "get_color", 0) : nullptr;
    mLightGetIntensity = g_lightCls ? FindMethodUp(g_lightCls, "get_intensity", 0) : nullptr;
    mLightGetType = g_lightCls ? FindMethodUp(g_lightCls, "get_type", 0) : nullptr;
    mLightGetRange = g_lightCls ? FindMethodUp(g_lightCls, "get_range", 0) : nullptr;
    mBehavEnabled = g_behavCls ? FindMethodUp(g_behavCls, "get_isActiveAndEnabled", 0) : nullptr;
    mGcOnClicked = FindMethodUp(g_gcCls, "OnClicked", 0);

    mLcCurLevel = findOwn(g_levelsCtrlCls, "get_CurrentLevel", 0);
    mLcSetCurLevel = findOwn(g_levelsCtrlCls, "SetCurrentLevel", 1);
    mPauseBack = findOwn(g_pauseBackCls, "BackToMenu", 0);
    mPickBack = findOwn(g_pickMenuCls, "BackToMenu", 0);
    mRepeatLvl = findOwn(g_repeatBtnCls, "RepeatLevel", 0);
    mUnlockedHome = findOwn(g_unlockedPanelCls, "HomeButtonPressed", 0);

    fSpList = g_savePtsCtrlCls ? FindFieldUp(g_savePtsCtrlCls, "kfl") : nullptr;
    if (!fSpList && g_savePtsCtrlCls) fSpList = FindFieldByTypeContains(g_savePtsCtrlCls, "SavePosition");

    // Read-only discovery log of DancingLine.UI exit/menu/clear/gameover panel classes for diagnostics
    if (Api().image_get_class_count && Api().image_get_class && Api().class_get_name && Api().class_get_methods && Api().method_get_name) {
        size_t clsCount = Api().image_get_class_count(acs);
        for (size_t ci = 0; ci < clsCount; ++ci) {
            Il2CppClass* kc = Api().image_get_class(acs, ci);
            if (!kc) continue;
            const char* cname = Api().class_get_name(kc);
            if (!cname) continue;
            std::string interesting;
            void* miter = nullptr;
            while (const MethodInfo* km = Api().class_get_methods(kc, &miter)) {
                const char* mname = Api().method_get_name(km);
                if (!mname) continue;
                if (strstr(mname, "BackToMenu") || strstr(mname, "ReturnToMenu") || strstr(mname, "GoToMenu") ||
                    strstr(mname, "HomeButton") || strstr(mname, "ExitToMenu") || strstr(mname, "GoHome")) {
                    if (!interesting.empty()) interesting += ",";
                    interesting += mname;
                }
            }
            if (!interesting.empty()) {
                Log("gameplay_tracker: ui-candidate '%s' -> [%s]", cname, interesting.c_str());
            }
        }
    }

    Log("gameplay_tracker: cached reflection (OnUpdate=%p, GcCurTime=%p, HeroObj=%p, HintTap=%p, HintLine=%p)",
        mLvlOnUpdate, mGcCurTime, fGcHeroObj, g_hintTapCls, g_hintLineCls);
    return true;
}

std::string ReadLevelKeyAndTitle(Il2CppObject* lvl, std::string& outTitle, std::string* outRemix = nullptr, bool* outIsRemix = nullptr) {
    std::string key;
    outTitle.clear();
    if (outRemix) outRemix->clear();
    if (outIsRemix) *outIsRemix = false;
    if (!IsUnityObjectAlive(lvl)) return key;
    if (Il2CppObject* s = InvokeSafe(mLvlGetName, lvl, nullptr)) key = Il2CppStrToUtf8(reinterpret_cast<Il2CppString*>(s));
    if (mLvlFullTitle) {
        if (Il2CppObject* s = InvokeSafe(mLvlFullTitle, lvl, nullptr)) outTitle = Il2CppStrToUtf8(reinterpret_cast<Il2CppString*>(s));
    }
    if (outTitle.empty()) {
        if (Il2CppObject* s = InvokeSafe(mLvlGetTitle, lvl, nullptr)) outTitle = Il2CppStrToUtf8(reinterpret_cast<Il2CppString*>(s));
    }
    if (outRemix && mLvlRemixTitle) {
        if (Il2CppObject* s = InvokeSafe(mLvlRemixTitle, lvl, nullptr)) *outRemix = Il2CppStrToUtf8(reinterpret_cast<Il2CppString*>(s));
    }
    if (outIsRemix && mLvlIsRemixOn) {
        *outIsRemix = GetBoolProp(mLvlIsRemixOn, lvl, false);
    }
    if (key.empty()) key = outTitle;
    return key;
}

void ExtractSavePoints(Il2CppObject* lvl) {
    g_checkpoints.clear();
    if (!IsUnityObjectAlive(lvl) || !mLvlGetSavePoints || !fSpList) return;
    Il2CppObject* spCtrl = InvokeSafe(mLvlGetSavePoints, lvl, nullptr);
    if (!spCtrl) return;
    Il2CppObject* listObj = nullptr;
    Api().field_get_value(spCtrl, fSpList, &listObj);
    if (!listObj) return;

    Il2CppClass* listCls = Api().object_get_class(listObj);
    const MethodInfo* mCount = FindMethodUp(listCls, "get_Count", 0);
    const MethodInfo* mItem = FindMethodUp(listCls, "get_Item", 1);
    if (!mCount || !mItem) return;

    int count = GetIntProp(mCount, listObj, 0);
    for (int i = 0; i < count && i < 24; ++i) {
        int idx = i;
        void* args[1] = { &idx };
        Il2CppObject* item = InvokeSafe(mItem, listObj, args);
        if (!item) continue;
        Il2CppClass* ic = Api().object_get_class(item);
        float foundTime = -1.0f;
        const MethodInfo* mGetTime = FindMethodUp(ic, "get_Time", 0);
        if (!mGetTime) mGetTime = FindMethodUp(ic, "get_time", 0);
        if (mGetTime) {
            foundTime = GetFloatProp(mGetTime, item, -1.0f);
        } else if (Api().class_get_fields && Api().field_get_name && Api().field_get_type && Api().type_get_name) {
            void* fiter = nullptr;
            while (FieldInfo* f = Api().class_get_fields(ic, &fiter)) {
                const char* fn = Api().field_get_name(f);
                char* ft = Api().type_get_name(Api().field_get_type(f));
                if (ft && strcmp(ft, "System.Single") == 0 && fn && (strstr(fn, "Time") || strstr(fn, "time"))) {
                    Api().field_get_value(item, f, &foundTime);
                    if (Api().free_mem) Api().free_mem(ft);
                    break;
                }
                if (ft && Api().free_mem) Api().free_mem(ft);
            }
        }
        if (foundTime > 0.1f && (g_checkpoints.empty() || std::fabs(foundTime - g_checkpoints.back()) > 0.5f)) {
            g_checkpoints.push_back(foundTime);
        }
    }
    std::sort(g_checkpoints.begin(), g_checkpoints.end());
    Log("gameplay_tracker: extracted %zu savepoints from '%s'", g_checkpoints.size(), g_lvlKey.c_str());
}

void RebuildBurstAndStraightSegments() {
    g_bursts.clear();
    g_straights.clear();
    std::sort(g_clickTimes.begin(), g_clickTimes.end());

    const CompanionConfig& cfg = GetConfig();
    int minClicks = std::max(3, cfg.burstMinClicks);
    float winSec = std::max(0.4f, cfg.burstWindowSec);
    float straightMin = std::max(2.5f, cfg.straightMinSec);

    size_t i = 0;
    while (i + static_cast<size_t>(minClicks) <= g_clickTimes.size()) {
        if (g_clickTimes[i + minClicks - 1] - g_clickTimes[i] <= winSec) {
            size_t j = i + minClicks - 1;
            while (j + 1 < g_clickTimes.size() && (g_clickTimes[j + 1] - g_clickTimes[j]) <= 0.45f) {
                ++j;
            }
            BurstSegment seg;
            seg.startTime = g_clickTimes[i];
            seg.endTime = g_clickTimes[j];
            seg.clickCount = static_cast<int>(j - i + 1);
            if (!g_bursts.empty() && seg.startTime - g_bursts.back().endTime <= 1.0f) {
                g_bursts.back().endTime = seg.endTime;
                g_bursts.back().clickCount += seg.clickCount;
            } else {
                g_bursts.push_back(seg);
            }
            i = j + 1;
        } else {
            ++i;
        }
    }

    for (size_t k = 0; k + 1 < g_clickTimes.size(); ++k) {
        float gap = g_clickTimes[k + 1] - g_clickTimes[k];
        if (gap >= straightMin) {
            g_straights.push_back({ g_clickTimes[k], g_clickTimes[k + 1], false });
        }
    }
}

void AnalyzeClickTimeline(Il2CppObject* lvl) {
    g_clickTimes.clear();
    g_bursts.clear();
    g_straights.clear();
    if (!lvl || !g_lccCls || !mLccGetClicks || !mResFindAll) return;

    void* fArgs[1] = { Api().type_get_object(Api().class_get_type(g_lccCls)) };
    auto* lccArr = reinterpret_cast<Il2CppArray*>(InvokeSafe(mResFindAll, nullptr, fArgs));
    if (!lccArr || Api().array_length(lccArr) == 0) return;

    Il2CppObject* lcc = reinterpret_cast<Il2CppObject**>(reinterpret_cast<uint8_t*>(lccArr) + 0x20)[0];
    if (!IsUnityObjectAlive(lcc)) return;

    void* gArgs[1] = { lvl };
    auto* arr = reinterpret_cast<Il2CppArray*>(InvokeSafe(mLccGetClicks, lcc, gArgs));
    if (!arr) return;
    uint32_t len = Api().array_length(arr);
    if (len == 0) return;

    const float* raw = reinterpret_cast<const float*>(reinterpret_cast<uint8_t*>(arr) + 0x20);
    g_clickTimes.assign(raw, raw + len);
    RebuildBurstAndStraightSegments();

    Log("gameplay_tracker: analyzed '%s' (LCC) -> %zu clicks, %zu burst segments, %zu long straights",
        g_lvlKey.c_str(), g_clickTimes.size(), g_bursts.size(), g_straights.size());
}

void RefreshDiamondWatches(Il2CppObject* lvl, float currentTime) {
    (void)currentTime;
    g_diamonds.clear();
    if (!lvl || !fLvlDiamondsList) return;
    Il2CppObject* listObj = nullptr;
    Api().field_get_value(lvl, fLvlDiamondsList, &listObj);
    if (!listObj) return;

    Il2CppClass* listCls = Api().object_get_class(listObj);
    const MethodInfo* mCount = FindMethodUp(listCls, "get_Count", 0);
    const MethodInfo* mItem = FindMethodUp(listCls, "get_Item", 1);
    if (!mCount || !mItem) return;

    int count = GetIntProp(mCount, listObj, 0);
    for (int i = 0; i < count; ++i) {
        int idx = i;
        void* args[1] = { &idx };
        Il2CppObject* d = InvokeSafe(mItem, listObj, args);
        if (!IsUnityObjectAlive(d)) continue;

        bool isCol = false;
        if (mDbIsCollected) {
            const MethodInfo* vm = Api().object_get_virtual_method ? Api().object_get_virtual_method(d, mDbIsCollected) : mDbIsCollected;
            isCol = GetBoolProp(vm ? vm : mDbIsCollected, d, false);
        }
        float dt = -1.0f;
        if (mDiamTime && (!g_diamontCls || Api().object_get_class(d) == g_diamontCls)) {
            dt = GetFloatProp(mDiamTime, d, -1.0f);
        }
        g_diamonds.push_back({ d, i, dt, false, isCol, 1e9f, 0.0f });
    }
    Log("gameplay_tracker: watching %zu diamonds in '%s' (spatial mode)", g_diamonds.size(), g_lvlKey.c_str());
}

void PublishStateSnapshotNow(bool inLevel, int pct, float lvlTime, int diamonds, int crowns) {
    const char* phaseName =
        g_phase == RunPhase::Playing ? "playing" :
        g_phase == RunPhase::PostCrashModal ? "post_crash" :
        g_phase == RunPhase::PostClearModal ? "post_clear" :
        g_phase == RunPhase::ReadyToStart ? "ready" : "menu";
    bool canStart = (inLevel && IsUnityObjectAlive(g_activeLevel) && mLvlCanStart)
        ? GetBoolProp(mLvlCanStart, g_activeLevel, false) : false;
    bool waitingScript = (g_effectivePlayMode == "autopilot" && inLevel && g_phase != RunPhase::Playing && !g_scriptReadyForLvl);
    char sbuf[1400];
    snprintf(sbuf, sizeof(sbuf),
        "{\"type\":\"state\",\"in_level\":%s,\"phase\":\"%s\",\"level\":\"%s\",\"level_title\":\"%s\","
        "\"percent\":%d,\"time\":%.1f,\"diamonds\":%d,\"total_diamonds\":%zu,\"crowns\":%d,"
        "\"clicks\":%zu,\"bursts\":%zu,\"attempts\":%d,\"revives\":%d,"
        "\"play_mode\":\"%s\",\"mode_locked\":%s,\"paused\":%s,\"env_brightness\":%.2f,"
        "\"can_start\":%s,\"script_ready\":%s,\"script_revision\":%d,\"waiting_script\":%s}",
        inLevel ? "true" : "false", phaseName,
        JsonEscape(g_lvlKey).c_str(), JsonEscape(g_lvlTitle).c_str(),
        pct, lvlTime, diamonds, g_diamonds.size(), crowns,
        g_clickTimes.size(), g_bursts.size(), g_attemptsInLevel, g_revivesInLevel,
        JsonEscape(g_effectivePlayMode).c_str(),
        g_modeLockedInRun ? "true" : "false",
        g_isPausedCached ? "true" : "false",
        g_lastEnvBrightness,
        canStart ? "true" : "false",
        g_scriptReadyForLvl ? "true" : "false",
        g_scriptReadyForLvl ? g_execScript.revision : 0,
        waitingScript ? "true" : "false");
    SetCurrentStateJson(sbuf);
}

bool CanChangeModeNow() {
    return (g_phase != RunPhase::Playing);
}

bool TryGetHeadPosition(Il2CppObject* gc, Vector3& outPos);

float GetTrackTime(Il2CppObject* lvl, Il2CppObject* gc, float fallbackLvlTime) {
    if (IsUnityObjectAlive(gc) && mGcCurTime) {
        float gcCt = GetFloatProp(mGcCurTime, gc, -1.0f);
        if (gcCt >= 0.0f) return gcCt;
    }
    (void)lvl;
    return fallbackLvlTime;
}

float ComputePointToSegmentDistXZ(float px, float pz, float ax, float az, float bx, float bz) {
    float vx = bx - ax;
    float vz = bz - az;
    float lenSq = vx * vx + vz * vz;
    if (lenSq < 1e-6f) {
        return std::hypot(px - ax, pz - az);
    }
    float t = std::clamp(((px - ax) * vx + (pz - az) * vz) / lenSq, 0.0f, 1.0f);
    float cx = ax + t * vx;
    float cz = az + t * vz;
    return std::hypot(px - cx, pz - cz);
}

void ExtractGuidePath(Il2CppObject* lvl) {
    g_guidePoints.clear();
    g_guideLineCount = 0;
    g_apGuideCursor = 0;
    g_levelSpeed = 1.0f;
    if (!IsUnityObjectAlive(lvl)) return;
    if (mLvlGetSpeed) {
        float sp = GetFloatProp(mLvlGetSpeed, lvl, 1.0f);
        if (sp > 0.05f && sp < 10.0f) g_levelSpeed = sp;
    }
    if (!mResFindAll || !mCompGetTr || !mTrGetPos) return;

    auto readCompPos = [&](Il2CppObject* comp, Vector3& outPos) -> bool {
        if (!IsUnityObjectAlive(comp)) return false;
        Il2CppObject* tr = InvokeSafe(mCompGetTr, comp, nullptr);
        if (!IsUnityObjectAlive(tr)) return false;
        if (Il2CppObject* po = InvokeSafe(mTrGetPos, tr, nullptr)) {
            outPos = *reinterpret_cast<Vector3*>(Api().object_unbox(po));
            return (std::fabs(outPos.x) + std::fabs(outPos.y) + std::fabs(outPos.z)) > 0.001f;
        }
        return false;
    };

    auto readCompNames = [&](Il2CppObject* comp) -> std::string {
        if (!IsUnityObjectAlive(comp) || !mObjGetName) return "?";
        std::string goName = "?";
        if (mCompGetGo) {
            if (Il2CppObject* go = InvokeSafe(mCompGetGo, comp, nullptr)) {
                if (auto* s = reinterpret_cast<Il2CppString*>(InvokeSafe(mObjGetName, go, nullptr))) {
                    goName = Il2CppStrToUtf8(s);
                }
            }
        }
        std::string parentName;
        if (mCompGetTr && mTrGetParent) {
            if (Il2CppObject* tr = InvokeSafe(mCompGetTr, comp, nullptr)) {
                if (Il2CppObject* ptr = InvokeSafe(mTrGetParent, tr, nullptr)) {
                    if (auto* ps = reinterpret_cast<Il2CppString*>(InvokeSafe(mObjGetName, ptr, nullptr))) {
                        parentName = Il2CppStrToUtf8(ps);
                    }
                }
            }
        }
        return parentName.empty() ? goName : (goName + "<-" + parentName);
    };

    struct RawLine {
        float startT = 0.0f;
        float endT = 0.0f;
        Vector3 startPos{ 0.f, 0.f, 0.f };
        Vector3 endPos{ 0.f, 0.f, 0.f };
        bool hasEnd = false;
        bool ownerMatched = true;
    };
    std::vector<RawLine> rawLines;
    if (g_hintLineCls && Api().class_get_type && Api().type_get_object) {
        void* args[1] = { Api().type_get_object(Api().class_get_type(g_hintLineCls)) };
        if (auto* arr = reinterpret_cast<Il2CppArray*>(InvokeSafe(mResFindAll, nullptr, args))) {
            uint32_t len = Api().array_length(arr);
            auto** items = reinterpret_cast<Il2CppObject**>(reinterpret_cast<uint8_t*>(arr) + 0x20);
            std::vector<RawLine> lineCands;
            lineCands.reserve(len);
            size_t lOwnerMatched = 0;
            size_t lOwnerNull = 0;
            for (uint32_t i = 0; i < len; ++i) {
                Il2CppObject* hl = items[i];
                if (!IsUnityObjectAlive(hl)) continue;
                bool oMatch = true;
                if (fLineLvl) {
                    Il2CppObject* owner = nullptr;
                    Api().field_get_value(hl, fLineLvl, &owner);
                    if (owner && owner != lvl) continue;
                    oMatch = (owner == lvl);
                    if (oMatch) lOwnerMatched++;
                    else lOwnerNull++;
                }
                RawLine rl;
                rl.ownerMatched = oMatch;
                if (!readCompPos(hl, rl.startPos)) continue;
                if (fLineVisibleTime) Api().field_get_value(hl, fLineVisibleTime, &rl.startT);
                if (fLineEndTime) Api().field_get_value(hl, fLineEndTime, &rl.endT);
                if (fLineEndPos) {
                    Il2CppObject* etr = nullptr;
                    Api().field_get_value(hl, fLineEndPos, &etr);
                    if (IsUnityObjectAlive(etr)) {
                        if (Il2CppObject* po = InvokeSafe(mTrGetPos, etr, nullptr)) {
                            rl.endPos = *reinterpret_cast<Vector3*>(Api().object_unbox(po));
                            rl.hasEnd = true;
                        }
                    }
                }
                lineCands.push_back(rl);
            }
            bool filterLineNull = (lOwnerMatched >= 5 && lOwnerNull > 0);
            for (const auto& lc : lineCands) {
                if (filterLineNull && !lc.ownerMatched) continue;
                rawLines.push_back(lc);
            }
        }
    }
    g_guideLineCount = rawLines.size();

    struct RawTapCandidate {
        GuidePoint gp;
        bool activeScene = true;
        bool ownerMatched = true;
        Il2CppObject* comp = nullptr;
    };
    std::vector<RawTapCandidate> cleanCands;
    size_t ownerMatchedCnt = 0;
    size_t ownerNullCnt = 0;
    size_t inactiveCnt = 0;
    size_t spikesRemoved = 0;

    if (g_hintTapCls && fTapTrigTime && Api().class_get_type && Api().type_get_object) {
        void* args[1] = { Api().type_get_object(Api().class_get_type(g_hintTapCls)) };
        if (auto* arr = reinterpret_cast<Il2CppArray*>(InvokeSafe(mResFindAll, nullptr, args))) {
            uint32_t len = Api().array_length(arr);
            auto** items = reinterpret_cast<Il2CppObject**>(reinterpret_cast<uint8_t*>(arr) + 0x20);
            std::vector<RawTapCandidate> rawCands;
            rawCands.reserve(len);
            for (uint32_t i = 0; i < len; ++i) {
                Il2CppObject* ht = items[i];
                if (!IsUnityObjectAlive(ht)) continue;
                bool oMatch = true;
                if (fTapLvl) {
                    Il2CppObject* owner = nullptr;
                    Api().field_get_value(ht, fTapLvl, &owner);
                    if (owner && owner != lvl) continue;
                    oMatch = (owner == lvl);
                    if (oMatch) ownerMatchedCnt++;
                    else ownerNullCnt++;
                }
                float trigT = -1.0f;
                Api().field_get_value(ht, fTapTrigTime, &trigT);
                if (trigT < 0.0f || trigT > 1800.0f) continue;
                Vector3 wp{ 0.f, 0.f, 0.f };
                if (!readCompPos(ht, wp)) continue;

                bool act = true;
                if (mCompGetGo && mGoActiveInHier) {
                    Il2CppObject* go = InvokeSafe(mCompGetGo, ht, nullptr);
                    if (!IsUnityObjectAlive(go) || !GetBoolProp(mGoActiveInHier, go, false)) act = false;
                }
                if (act && mBehavEnabled && !GetBoolProp(mBehavEnabled, ht, true)) act = false;

                float trigDist = 1.0f;
                if (fTapTrigDist) Api().field_get_value(ht, fTapTrigDist, &trigDist);
                GuidePoint gp;
                gp.timeSec = trigT;
                gp.worldPos = wp;
                gp.tapDistance = std::clamp(trigDist, 0.3f, 4.0f);
                rawCands.push_back({ gp, act, oMatch, ht });
            }

            bool filterNullOwner = (ownerMatchedCnt >= 5 && ownerNullCnt > 0);
            std::vector<RawTapCandidate> ownerCands;
            ownerCands.reserve(rawCands.size());
            size_t activeCnt = 0;
            for (const auto& c : rawCands) {
                if (filterNullOwner && !c.ownerMatched) continue;
                if (c.activeScene) activeCnt++;
                else inactiveCnt++;
                ownerCands.push_back(c);
            }
            if (filterNullOwner) {
                Log("guide_path: filtered %zu null-owner HintTapFields (kept %zu owned by level)",
                    ownerNullCnt, ownerCands.size());
            }

            bool filterInactive = (activeCnt >= 5 && inactiveCnt > 0);
            std::vector<RawTapCandidate> filteredCands;
            filteredCands.reserve(ownerCands.size());
            for (const auto& c : ownerCands) {
                if (filterInactive && !c.activeScene) continue;
                filteredCands.push_back(c);
            }
            if (filterInactive) {
                Log("guide_path: filtered %zu inactive branch HintTapFields (kept %zu active)",
                    inactiveCnt, filteredCands.size());
            }

            std::stable_sort(filteredCands.begin(), filteredCands.end(),
                [](const RawTapCandidate& a, const RawTapCandidate& b) { return a.gp.timeSec < b.gp.timeSec; });

            std::vector<RawTapCandidate> dedupCands;
            dedupCands.reserve(filteredCands.size());
            for (const auto& c : filteredCands) {
                if (!dedupCands.empty()) {
                    const auto& prev = dedupCands.back().gp;
                    float dXZ = std::hypot(c.gp.worldPos.x - prev.worldPos.x, c.gp.worldPos.z - prev.worldPos.z);
                    if (std::fabs(c.gp.timeSec - prev.timeSec) < 0.03f && dXZ < 0.8f) continue;
                }
                dedupCands.push_back(c);
            }

            // Filter isolated 1-point teleport spikes (jumps >16u out and >16u straight back in <=1.25s)
            cleanCands.reserve(dedupCands.size());
            for (size_t i = 0; i < dedupCands.size(); ++i) {
                if (i > 0 && i + 1 < dedupCands.size() && !cleanCands.empty()) {
                    const auto& prev = cleanCands.back().gp;
                    const auto& cur = dedupCands[i].gp;
                    const auto& next = dedupCands[i + 1].gp;
                    float spanDt = next.timeSec - prev.timeSec;
                    float dPrevCur = std::hypot(cur.worldPos.x - prev.worldPos.x, cur.worldPos.z - prev.worldPos.z);
                    float dCurNext = std::hypot(next.worldPos.x - cur.worldPos.x, next.worldPos.z - cur.worldPos.z);
                    float dPrevNext = std::hypot(next.worldPos.x - prev.worldPos.x, next.worldPos.z - prev.worldPos.z);
                    float dyPrevNext = std::fabs(next.worldPos.y - prev.worldPos.y);
                    if (spanDt >= 0.05f && spanDt <= 1.25f &&
                        dPrevCur > 16.0f && dCurNext > 16.0f && dPrevNext <= 14.0f && dyPrevNext <= 2.8f) {
                        Log("guide_path: dropped 1-pt outlier spike @ %.3fs (pos=%.2f,%.2f,%.2f, out=%.1fu, back=%.1fu, prevNext=%.1fu, obj=%s)",
                            cur.timeSec, cur.worldPos.x, cur.worldPos.y, cur.worldPos.z,
                            dPrevCur, dCurNext, dPrevNext, readCompNames(dedupCands[i].comp).c_str());
                        spikesRemoved++;
                        continue;
                    }
                }
                cleanCands.push_back(dedupCands[i]);
            }

            g_guidePoints.reserve(cleanCands.size());
            for (const auto& c : cleanCands) {
                g_guidePoints.push_back(c.gp);
            }
        }
    }

    // Derive incoming segment unit vectors (naturally adapts to The_Maze rotations & splits).
    // Note: HintLine[0] connects HintTapField[0] -> [1] (orthogonal to start->[0]), so index 0's
    // incoming approach vector is populated reliably from StartLevel startHeadPos -> guide[0].
    size_t breakCount = 0;
    for (size_t i = 0; i < g_guidePoints.size(); ++i) {
        g_guidePoints[i].index = static_cast<int>(i);
        if (i == 0) {
            g_guidePoints[0].hasSegDir = false;
            continue;
        }
        const GuidePoint& prev = g_guidePoints[i - 1];
        GuidePoint& cur = g_guidePoints[i];
        float dx = cur.worldPos.x - prev.worldPos.x;
        float dz = cur.worldPos.z - prev.worldPos.z;
        float signedDy = cur.worldPos.y - prev.worldPos.y;
        float dy = std::fabs(signedDy);
        float len = std::hypot(dx, dz);
        float dt = std::max(0.05f, cur.timeSec - prev.timeSec);
        if (len >= 0.25f && dy <= 2.8f && len <= std::max(14.0f, dt * 32.0f + 6.0f)) {
            cur.segDirX = dx / len;
            cur.segDirZ = dz / len;
            cur.segLenXZ = len;
            cur.hasSegDir = true;
        } else {
            cur.hasJumpBreak = true;
            cur.jumpGapDy = signedDy;
            cur.jumpGapDist = len;
            breakCount++;
        }
    }

    Log("guide_path: extracted %zu HintTapFields (%zu HintLines, %zu breaks, ownerMatch=%zu, ownerNull=%zu, spikes=%zu), levelSpeed=%.3f for '%s'",
        g_guidePoints.size(), g_guideLineCount, breakCount, ownerMatchedCnt, ownerNullCnt, spikesRemoved, g_levelSpeed, g_lvlKey.c_str());
    if ((breakCount > 0 || ownerNullCnt > 0 || spikesRemoved > 0) && !cleanCands.empty()) {
        size_t logN = std::min<size_t>(6, cleanCands.size());
        for (size_t di = 0; di < logN; ++di) {
            const auto& dc = cleanCands[di];
            Log("guide_path: sample[%zu] t=%.3fs pos=(%.2f,%.2f,%.2f) ownerMatch=%d act=%d obj=%s",
                di, dc.gp.timeSec, dc.gp.worldPos.x, dc.gp.worldPos.y, dc.gp.worldPos.z,
                dc.ownerMatched ? 1 : 0, dc.activeScene ? 1 : 0, readCompNames(dc.comp).c_str());
        }
    }
}

const GuidePoint* FindGuidePointByTime(float timeSec, float maxDtSec, size_t hintIdx, size_t* outIdx = nullptr) {
    if (g_guidePoints.empty()) return nullptr;
    size_t start = (hintIdx > 6) ? (hintIdx - 6) : 0;
    const GuidePoint* best = nullptr;
    float bestAbsDt = maxDtSec;
    size_t bestI = 0;
    for (size_t i = start; i < g_guidePoints.size(); ++i) {
        float dt = g_guidePoints[i].timeSec - timeSec;
        float adt = std::fabs(dt);
        if (adt <= bestAbsDt) {
            bestAbsDt = adt;
            best = &g_guidePoints[i];
            bestI = i;
        }
        if (dt > maxDtSec) break;
    }
    if (!best && start > 0) {
        for (size_t i = 0; i < g_guidePoints.size(); ++i) {
            float adt = std::fabs(g_guidePoints[i].timeSec - timeSec);
            if (adt <= bestAbsDt) {
                bestAbsDt = adt;
                best = &g_guidePoints[i];
                bestI = i;
            }
        }
    }
    if (best && outIdx) *outIdx = bestI;
    return best;
}

void RecordTurnTrace(int playbookStepIdx, float actualTime, float expectedTime,
                     const Vector3& pos, bool hasPos, int dir, float heroSpeed, int curFrame,
                     uint8_t execMode = 0, float spatialDy = 0.0f, float spatialDistXZ = -1.0f, bool nearJumpBreak = false) {
    TurnTraceEntry e;
    e.seq = static_cast<int>(g_turnTrace.size()) + 1;
    e.playbookStepIdx = playbookStepIdx;
    e.actualTimeSec = actualTime;
    e.expectedTimeSec = expectedTime;
    e.pos = pos;
    e.hasPos = hasPos;
    e.dir = dir;
    e.heroSpeed = heroSpeed;
    e.execMode = execMode;
    e.spatialDy = spatialDy;
    e.spatialDistXZ = spatialDistXZ;
    e.nearJumpBreak = nearJumpBreak;

    size_t matchedIdx = 0;
    const GuidePoint* bestGp = nullptr;
    if (!g_guidePoints.empty()) {
        // Match closest GuidePoint in both time (<= 0.50s) and local 3D space (<= 6.5u)
        float bestScore = 1e9f;
        for (size_t i = 0; i < g_guidePoints.size(); ++i) {
            const auto& gp = g_guidePoints[i];
            float adt = std::fabs(gp.timeSec - actualTime);
            if (adt > 0.50f) continue;
            float d3 = hasPos
                ? std::sqrt((pos.x - gp.worldPos.x) * (pos.x - gp.worldPos.x) +
                            (pos.y - gp.worldPos.y) * (pos.y - gp.worldPos.y) +
                            (pos.z - gp.worldPos.z) * (pos.z - gp.worldPos.z))
                : 0.0f;
            if (hasPos && (d3 > 6.5f || std::fabs(pos.y - gp.worldPos.y) > 2.6f)) continue;
            float score = adt + d3 * 0.08f;
            if (score < bestScore) {
                bestScore = score;
                bestGp = &gp;
                matchedIdx = i;
            }
        }
    }
    if (bestGp) {
        e.matchedGuide = true;
        e.guideIdx = static_cast<int>(matchedIdx);
        e.guideTimeSec = bestGp->timeSec;
        e.guideDtMs = (actualTime - bestGp->timeSec) * 1000.0f;
        if (hasPos) {
            float dx = pos.x - bestGp->worldPos.x;
            float dz = pos.z - bestGp->worldPos.z;
            if (bestGp->hasSegDir) {
                float perpX = -bestGp->segDirZ;
                float perpZ = bestGp->segDirX;
                e.lateralOffset = std::fabs(dx * perpX + dz * perpZ);
                e.alongOffset = dx * bestGp->segDirX + dz * bestGp->segDirZ;
            } else {
                e.lateralOffset = std::hypot(dx, dz);
            }
        }
    }
    g_turnTrace.push_back(e);
    g_lastTurnTrackTime = actualTime;
    g_lastTurnFrame = curFrame;
}

void UpdateSegmentDriftSample(float trackTime, const Vector3& headPos) {
    if (g_guidePoints.size() < 2) return;
    if (trackTime - g_lastSegSampleTime < 0.08f) return;
    g_lastSegSampleTime = trackTime;

    float bestDist = 1e9f;
    for (size_t i = 1; i < g_guidePoints.size(); ++i) {
        const auto& a = g_guidePoints[i - 1];
        const auto& b = g_guidePoints[i];
        if (trackTime < a.timeSec - 0.15f || trackTime > b.timeSec + 0.15f) continue;
        if (!b.hasSegDir || b.hasJumpBreak) continue;
        if (std::fabs(headPos.y - b.worldPos.y) > 2.2f) continue;
        float d = ComputePointToSegmentDistXZ(headPos.x, headPos.z, a.worldPos.x, a.worldPos.z, b.worldPos.x, b.worldPos.z);
        if (d < bestDist) bestDist = d;
    }
    if (bestDist <= 6.0f && bestDist > g_segMaxDrift) {
        g_segMaxDrift = bestDist;
        g_segMaxDriftTime = trackTime;
    }
}

std::string BuildDriftJsonFragment(bool includeMissedDiamonds) {
    bool hasGuide = !g_guidePoints.empty();
    int matchedCount = 0;
    float baseLat = 1e9f;
    for (size_t i = 0; i < g_turnTrace.size(); ++i) {
        if (!g_turnTrace[i].matchedGuide || g_turnTrace[i].lateralOffset < 0.0f) continue;
        matchedCount++;
        if (i < 6) baseLat = std::min(baseLat, g_turnTrace[i].lateralOffset);
    }
    if (baseLat > 100.0f) baseLat = 0.0f;
    baseLat = std::min(baseLat, 0.40f);
    float driftThresh = std::max(0.45f, baseLat + 0.25f);

    const TurnTraceEntry* firstDrift = nullptr;
    const TurnTraceEntry* firstCause = nullptr;
    const TurnTraceEntry* maxDrift = nullptr;

    for (size_t i = 0; i < g_turnTrace.size(); ++i) {
        const auto& cur = g_turnTrace[i];
        if (!cur.matchedGuide) continue;
        if (!maxDrift || cur.lateralOffset > maxDrift->lateralOffset) {
            maxDrift = &cur;
        }
        bool bigTimingErr = (std::fabs(cur.guideDtMs) >= 48.0f || std::fabs(cur.alongOffset) >= 0.42f);
        if (!firstDrift && cur.lateralOffset >= driftThresh) {
            firstDrift = &cur;
            if (i > 0 && g_turnTrace[i - 1].matchedGuide &&
                (cur.actualTimeSec - g_turnTrace[i - 1].actualTimeSec) <= 3.5f &&
                (std::fabs(g_turnTrace[i - 1].alongOffset) >= 0.28f || std::fabs(g_turnTrace[i - 1].guideDtMs) >= 32.0f)) {
                firstCause = &g_turnTrace[i - 1];
            } else {
                firstCause = &cur;
            }
        } else if (!firstCause && bigTimingErr) {
            // Peak along/time mistake prior to crash even if cube crashed before the next turn
            firstCause = &cur;
        }
    }
    const TurnTraceEntry* root = firstCause ? firstCause : firstDrift;

    // Collect top 5 hotspots by lateral/timing deviation
    std::vector<const TurnTraceEntry*> ranked;
    for (const auto& t : g_turnTrace) {
        if (!t.matchedGuide) continue;
        if (t.lateralOffset >= driftThresh * 0.75f || std::fabs(t.guideDtMs) >= 35.0f || std::fabs(t.alongOffset) >= 0.32f) {
            ranked.push_back(&t);
        }
    }
    std::sort(ranked.begin(), ranked.end(), [](const TurnTraceEntry* a, const TurnTraceEntry* b) {
        float sa = std::max(a->lateralOffset, std::fabs(a->alongOffset));
        float sb = std::max(b->lateralOffset, std::fabs(b->alongOffset));
        return sa > sb;
    });
    if (ranked.size() > 5) ranked.resize(5);

    std::string json = "{";
    char hbuf[256];
    snprintf(hbuf, sizeof(hbuf),
        "\"has_guide\":%s,\"guide_points\":%zu,\"level_speed\":%.3f,\"trace_turns\":%zu,\"matched_turns\":%d",
        hasGuide ? "true" : "false", g_guidePoints.size(), g_levelSpeed, g_turnTrace.size(), matchedCount);
    json += hbuf;

    if (root) {
        float reportOff = std::max(root->lateralOffset, std::fabs(root->alongOffset));
        snprintf(hbuf, sizeof(hbuf),
            ",\"first_drift_step\":%d,\"first_drift_pb_idx\":%d,\"first_drift_time\":%.3f,"
            "\"first_drift_guide_time\":%.3f,\"first_drift_dt_ms\":%.0f,\"first_drift_offset\":%.2f",
            root->seq, root->playbookStepIdx, root->actualTimeSec,
            root->guideTimeSec, root->guideDtMs, reportOff);
        json += hbuf;
    }
    if (maxDrift) {
        snprintf(hbuf, sizeof(hbuf),
            ",\"max_drift_step\":%d,\"max_drift_pb_idx\":%d,\"max_drift_time\":%.3f,\"max_drift_offset\":%.2f",
            maxDrift->seq, maxDrift->playbookStepIdx, maxDrift->actualTimeSec,
            std::max(maxDrift->lateralOffset, g_segMaxDrift));
        json += hbuf;
    } else if (g_segMaxDrift > 0.0f) {
        snprintf(hbuf, sizeof(hbuf),
            ",\"max_drift_time\":%.3f,\"max_drift_offset\":%.2f",
            g_segMaxDriftTime, g_segMaxDrift);
        json += hbuf;
    }

    json += ",\"hotspots\":[";
    for (size_t i = 0; i < ranked.size(); ++i) {
        if (i > 0) json += ",";
        const TurnTraceEntry* t = ranked[i];
        snprintf(hbuf, sizeof(hbuf),
            "{\"step\":%d,\"pb_idx\":%d,\"time\":%.3f,\"guide_time\":%.3f,\"dt_ms\":%.0f,\"offset\":%.2f}",
            t->seq, t->playbookStepIdx, t->actualTimeSec, t->guideTimeSec, t->guideDtMs,
            std::max(t->lateralOffset, std::fabs(t->alongOffset)));
        json += hbuf;
    }
    json += "]";

    if (includeMissedDiamonds) {
        float lastTrack = g_prevLvlTime;
        if (!g_turnTrace.empty()) lastTrack = std::max(lastTrack, g_turnTrace.back().actualTimeSec);
        json += ",\"missed_diamonds\":[";
        bool firstD = true;
        for (const auto& dw : g_diamonds) {
            if (!IsUnityObjectAlive(dw.obj)) continue;
            bool isCol = false;
            if (mDbIsCollected) {
                const MethodInfo* vm = Api().object_get_virtual_method ? Api().object_get_virtual_method(dw.obj, mDbIsCollected) : mDbIsCollected;
                isCol = GetBoolProp(vm ? vm : mDbIsCollected, dw.obj, false);
            }
            if (isCol) continue;
            bool passedInTime = dw.wasNear || dw.handled || (dw.diamTime >= 0.0f && dw.diamTime <= lastTrack + 0.8f);
            if (!passedInTime) continue;
            if (!firstD) json += ",";
            firstD = false;
            float repDist = (dw.minDist < 1000.0f) ? dw.minDist : -1.0f;
            snprintf(hbuf, sizeof(hbuf), "{\"idx\":%d,\"time\":%.2f,\"min_dist\":%.2f}",
                dw.index, dw.diamTime, repDist);
            json += hbuf;
        }
        json += "]";
    }

    // Spatial fallbacks (coord breaks / missing guide / clamps), unscripted turns (-1), and local HintTapField jump breaks
    int fallbackCount = 0;
    std::vector<const TurnTraceEntry*> fallbacks;
    int unscriptedCount = 0;
    std::vector<float> unscriptedTimes;
    for (const auto& t : g_turnTrace) {
        if (t.execMode >= 2) {
            fallbackCount++;
            fallbacks.push_back(&t);
        }
        if (t.playbookStepIdx < 0) {
            unscriptedCount++;
            unscriptedTimes.push_back(t.actualTimeSec);
        }
    }
    if (fallbackCount > 0) {
        snprintf(hbuf, sizeof(hbuf), ",\"fallback_count\":%d,\"spatial_fallbacks\":[", fallbackCount);
        json += hbuf;
        size_t startFb = fallbacks.size() > 4 ? (fallbacks.size() - 4) : 0;
        for (size_t i = startFb; i < fallbacks.size(); ++i) {
            if (i > startFb) json += ",";
            const TurnTraceEntry* t = fallbacks[i];
            const char* rsn = (t->execMode == 4) ? "coord_break" : (t->execMode == 3) ? "no_guide" : "spatial_clamp";
            snprintf(hbuf, sizeof(hbuf),
                "{\"step\":%d,\"pb_idx\":%d,\"time\":%.3f,\"reason\":\"%s\",\"dy\":%.2f,\"dist_xz\":%.2f}",
                t->seq, t->playbookStepIdx, t->actualTimeSec, rsn, t->spatialDy, t->spatialDistXZ);
            json += hbuf;
        }
        json += "]";
    }
    if (unscriptedCount > 0) {
        snprintf(hbuf, sizeof(hbuf), ",\"unscripted_count\":%d,\"unscripted_turns\":[", unscriptedCount);
        json += hbuf;
        size_t startU = unscriptedTimes.size() > 4 ? (unscriptedTimes.size() - 4) : 0;
        for (size_t i = startU; i < unscriptedTimes.size(); ++i) {
            if (i > startU) json += ",";
            snprintf(hbuf, sizeof(hbuf), "%.3f", unscriptedTimes[i]);
            json += hbuf;
        }
        json += "]";
    }

    int jumpBreakCount = 0;
    std::vector<const GuidePoint*> nearbyBreaks;
    float focusEnd = g_prevLvlTime > 0.0f ? g_prevLvlTime : (g_turnTrace.empty() ? 0.0f : g_turnTrace.back().actualTimeSec);
    float focusStart = root ? std::max(0.0f, root->actualTimeSec - 3.5f) : std::max(0.0f, focusEnd - 12.0f);
    for (const auto& gp : g_guidePoints) {
        if (!gp.hasJumpBreak) continue;
        jumpBreakCount++;
        if (gp.timeSec >= focusStart && gp.timeSec <= focusEnd + 2.5f) {
            nearbyBreaks.push_back(&gp);
        }
    }
    if (jumpBreakCount > 0) {
        snprintf(hbuf, sizeof(hbuf), ",\"guide_break_count\":%d,\"jump_breaks\":[", jumpBreakCount);
        json += hbuf;
        size_t jbLimit = std::min<size_t>(nearbyBreaks.size(), 4);
        for (size_t i = 0; i < jbLimit; ++i) {
            if (i > 0) json += ",";
            const GuidePoint* gp = nearbyBreaks[i];
            snprintf(hbuf, sizeof(hbuf), "{\"gp_idx\":%d,\"time\":%.3f,\"dy\":%.2f,\"dist\":%.2f}",
                gp->index, gp->timeSec, gp->jumpGapDy, gp->jumpGapDist);
            json += hbuf;
        }
        json += "]";
    }

    json += "}";
    return json;
}

void MoveApIndexToTime(float levelTime) {
    g_apNextClickIdx = 0;
    g_apGuideCursor = 0;
    constexpr float kStaleWindow = 0.18f;
    if (g_scriptReadyForLvl && !g_execScript.steps.empty()) {
        while (g_apNextClickIdx < g_execScript.steps.size() &&
               g_execScript.steps[g_apNextClickIdx].timeSec < levelTime - kStaleWindow) {
            g_apNextClickIdx++;
        }
    } else {
        while (g_apNextClickIdx < g_clickTimes.size() && g_clickTimes[g_apNextClickIdx] < levelTime - kStaleWindow) {
            g_apNextClickIdx++;
        }
    }
}

bool TriggerAutopilotTurn(Il2CppObject* lvl, Il2CppObject* gc, float targetTimeSec) {
    bool triggered = false;
    g_autopilotInjectingInput = true;
    int beforeDir = (IsUnityObjectAlive(gc) && mGcDirection) ? GetIntProp(mGcDirection, gc, -999) : -999;

    if (mLvlInvokeInput3 && IsUnityObjectAlive(lvl)) {
        int tapId = 0;
        float tArg = targetTimeSec;
        bool flag = false;
        void* args[3] = { &tapId, &tArg, &flag };
        InvokeSafe(mLvlInvokeInput3, lvl, args);
        int afterDir = (IsUnityObjectAlive(gc) && mGcDirection) ? GetIntProp(mGcDirection, gc, -999) : -999;
        if (beforeDir == -999 || afterDir != beforeDir) {
            triggered = true;
        } else {
            if (!g_apInvoke3FallbackLogged) {
                g_apInvoke3FallbackLogged = true;
                Log("autopilot: InvokeInput(3)(0, %.3f, false) did not flip dir (%d->%d), falling back to InvokeInput(1)",
                    targetTimeSec, beforeDir, afterDir);
            }
            if (mLvlInvokeInput1) {
                bool truth = true;
                void* a1[1] = { &truth };
                InvokeSafe(mLvlInvokeInput1, lvl, a1);
                triggered = true;
            }
        }
    } else if (mLvlInvokeInput1 && IsUnityObjectAlive(lvl)) {
        bool truth = true;
        void* args[1] = { &truth };
        InvokeSafe(mLvlInvokeInput1, lvl, args);
        triggered = true;
    } else if (mGcOnClicked && IsUnityObjectAlive(gc)) {
        InvokeSafe(mGcOnClicked, gc, nullptr);
        triggered = true;
    }
    g_autopilotInjectingInput = false;
    return triggered;
}

void TickAutopilot(Il2CppObject* lvl, Il2CppObject* gc, float trackTime, float unscaledDt) {
    if (g_effectivePlayMode != "autopilot" || !IsUnityObjectAlive(lvl) || g_finishingClearWait) return;
    if (g_apBoundLevel != lvl) {
        g_apBoundLevel = lvl;
        g_apLastLevelTime = -1.0f;
        g_apTriggeredCount = 0;
        MoveApIndexToTime(trackTime);
        Log("autopilot: bound level '%s' scriptReady=%d steps=%zu guide=%zu spd=%.3f startIdx=%zu at t=%.3f",
            g_lvlKey.c_str(), g_scriptReadyForLvl ? 1 : 0,
            g_scriptReadyForLvl ? g_execScript.steps.size() : g_clickTimes.size(),
            g_guidePoints.size(), g_levelSpeed, g_apNextClickIdx, trackTime);
    }

    if (!g_scriptReadyForLvl || g_execScript.steps.empty()) {
        return;
    }

    if (g_apLastLevelTime >= 0.0f && trackTime + 0.12f < g_apLastLevelTime) {
        MoveApIndexToTime(trackTime);
        Log("autopilot: time rewound %.3f -> %.3f, seek idx=%zu", g_apLastLevelTime, trackTime, g_apNextClickIdx);
    }

    constexpr float kStaleWindow = 0.18f;
    while (g_apNextClickIdx < g_execScript.steps.size() &&
           g_execScript.steps[g_apNextClickIdx].timeSec < trackTime - kStaleWindow) {
        g_apNextClickIdx++;
    }

    float fallbackStep = std::clamp(unscaledDt * g_levelSpeed, 0.001f, 0.10f);
    float observedStep = (g_apLastLevelTime >= 0.0f) ? std::max(0.0f, trackTime - g_apLastLevelTime) : 0.0f;
    float step = (observedStep > 0.0f) ? std::clamp(observedStep, 0.0f, 0.10f) : fallbackStep;
    float triggerHorizon = trackTime + step * 0.5f;

    int curFrame = mTimeFrameCount ? GetIntProp(mTimeFrameCount, nullptr, -1) : -1;
    Vector3 headPos{ 0.f, 0.f, 0.f };
    bool hasHead = IsUnityObjectAlive(gc) && TryGetHeadPosition(gc, headPos);
    int curDir = (IsUnityObjectAlive(gc) && mGcDirection) ? GetIntProp(mGcDirection, gc, 0) : 0;
    float heroSpd = (IsUnityObjectAlive(gc) && mGcHeroSpeed) ? GetFloatProp(mGcHeroSpeed, gc, 0.0f) : 0.0f;

    int fired = 0;
    while (g_apNextClickIdx < g_execScript.steps.size() && fired < 8) {
        const PlaybookExecStep& st = g_execScript.steps[g_apNextClickIdx];
        if (st.action == "pause") {
            if (triggerHorizon < st.timeSec) break;
            if (mLvlPauseLevel && IsUnityObjectAlive(lvl)) {
                InvokeSafe(mLvlPauseLevel, lvl, nullptr);
                QueueSpeech(st.note.empty() ? Loc(u8"按秘籍先暂停休整一下~", "Taking a scripted pause breather~") : st.note, 2.8f, "local", "focus");
                Log("autopilot: script PAUSE @ %.3fs (track=%.3fs)", st.timeSec, trackTime);
            }
            g_apNextClickIdx++;
            fired++;
            break;
        }

        // Spatial Anti-Accumulation Guardrail: only engage when step aligns with an active HintTapField segment
        bool shouldFire = false;
        const char* fireTag = "time";
        uint8_t execMode = 3; // 3 = time_no_guide
        float dbgAlong = 0.0f;
        float dbgDist = -1.0f;
        float dbgDy = 0.0f;
        size_t gpIdx = g_apGuideCursor;
        const GuidePoint* gp = (hasHead && !g_guidePoints.empty())
            ? FindGuidePointByTime(st.timeSec, 0.14f, g_apGuideCursor, &gpIdx) : nullptr;
        if (gp && gp->hasSegDir) {
            dbgDy = headPos.y - gp->worldPos.y;
            float dy = std::fabs(dbgDy);
            float dx = headPos.x - gp->worldPos.x;
            float dz = headPos.z - gp->worldPos.z;
            float distXZ = std::hypot(dx, dz);
            dbgDist = distXZ;
            if (dy <= 2.2f && distXZ <= 3.5f) {
                float along = dx * gp->segDirX + dz * gp->segDirZ;
                dbgAlong = along;
                g_apGuideCursor = gpIdx;
                if (trackTime < st.timeSec - 0.040f) {
                    break;
                }
                if (along >= -0.02f) {
                    shouldFire = true;
                    fireTag = "spatial_plane";
                    execMode = 1;
                } else if (trackTime >= st.timeSec + 0.045f) {
                    shouldFire = true;
                    fireTag = "spatial_clamp";
                    execMode = 2;
                } else {
                    break;
                }
            } else {
                execMode = 4; // 4 = time_coord_break (cube deviated >3.5u XZ or >2.2u Y from HintTapField)
            }
        }
        if (!shouldFire && fireTag[0] == 't') {
            if (triggerHorizon < st.timeSec) break;
            shouldFire = true;
        }

        if (st.action == "tap" && shouldFire) {
            int pbIdx = static_cast<int>(g_apNextClickIdx);
            if (TriggerAutopilotTurn(lvl, gc, trackTime)) {
                g_apTriggeredCount++;
                Vector3 postPos = headPos;
                bool hasPostPos = hasHead;
                if (TryGetHeadPosition(gc, postPos)) hasPostPos = true;
                int postDir = (IsUnityObjectAlive(gc) && mGcDirection) ? GetIntProp(mGcDirection, gc, curDir) : curDir;
                RecordTurnTrace(pbIdx, trackTime, st.timeSec, postPos, hasPostPos, postDir, heroSpd, curFrame,
                    execMode, dbgDy, dbgDist, gp ? gp->hasJumpBreak : false);
                if (g_apTriggeredCount <= 6 || (g_apTriggeredCount % 30) == 0 || execMode >= 3) {
                    Log("autopilot: tap #%d[%s] st=%.3f track=%.3f along=%.3f dist=%.2f dy=%.2f rev=%d",
                        g_apTriggeredCount, fireTag, st.timeSec, trackTime, dbgAlong, dbgDist, dbgDy, g_execScript.revision);
                }
            }
        }
        g_apNextClickIdx++;
        fired++;
    }
    g_apLastLevelTime = trackTime;
}

bool RunAutopilotTickFromOnUpdate(Il2CppObject* lvl, float rawDt) {
    if (!IsUnityObjectAlive(lvl)) return false;
    if (mLvlIsPlaying && !GetBoolProp(mLvlIsPlaying, lvl, false)) return false;
    if (mLvlGetPauseStatus && GetBoolProp(mLvlGetPauseStatus, lvl, false)) return false;

    Il2CppObject* gc = g_cachedGc;
    if (!IsUnityObjectAlive(gc) && mLvlHaracter) gc = InvokeSafe(mLvlHaracter, lvl, nullptr);
    if (!IsUnityObjectAlive(gc) && mGcInstance) gc = InvokeSafe(mGcInstance, nullptr, nullptr);
    g_cachedGc = gc;

    float lvlTime = mLvlCurTime ? GetFloatProp(mLvlCurTime, lvl, 0.0f) : 0.0f;
    float trackTime = GetTrackTime(lvl, gc, lvlTime);
    float dt = std::clamp(rawDt > 0.0f ? rawDt : 0.016f, 0.0005f, 0.10f);
    if (g_guidePoints.empty() && !g_lvlKey.empty()) {
        ExtractGuidePath(lvl);
    }

    int curFrame = mTimeFrameCount ? GetIntProp(mTimeFrameCount, nullptr, -1) : -1;
    g_apLastOnUpdateFrame = curFrame;
    g_apLastOnUpdateUnscaled = mTimeUnscaled ? GetFloatProp(mTimeUnscaled, nullptr, 0.0f) : 0.0f;
    TickAutopilot(lvl, gc, trackTime, dt);
    return true;
}

float ColorLuma(const Color& c) {
    return 0.2126f * std::clamp(c.r, 0.0f, 2.0f)
         + 0.7152f * std::clamp(c.g, 0.0f, 2.0f)
         + 0.0722f * std::clamp(c.b, 0.0f, 2.0f);
}

void SampleEnvironmentVisuals(float unscaledTime, TrackerFrameState& fs) {
    if (!fs.inLevel) {
        fs.hasEnvVisuals = false;
        g_lastEnvBrightness = 1.0f;
        return;
    }

    // Periodically refresh all scene Light components so local Point/Spot lights in dark stages (e.g. Halloween 40%+) stay tracked
    if (unscaledTime - g_lastLightScanUnscaled >= 0.65f) {
        g_lastLightScanUnscaled = unscaledTime;
        g_sceneLights.clear();
        g_cachedDirLight = nullptr;
        if (mResFindAll && g_lightCls && Api().class_get_type && Api().type_get_object) {
            void* args[1] = { Api().type_get_object(Api().class_get_type(g_lightCls)) };
            if (auto* arr = reinterpret_cast<Il2CppArray*>(InvokeSafe(mResFindAll, nullptr, args))) {
                uint32_t len = Api().array_length(arr);
                auto** items = reinterpret_cast<Il2CppObject**>(reinterpret_cast<uint8_t*>(arr) + 0x20);
                Il2CppObject* firstAny = nullptr;
                float bestDirInt = -1.0f;
                for (uint32_t i = 0; i < len; ++i) {
                    Il2CppObject* l = items[i];
                    if (!IsUnityObjectAlive(l)) continue;
                    g_sceneLights.push_back(l);
                    if (!firstAny) firstAny = l;
                    int ltype = mLightGetType ? GetIntProp(mLightGetType, l, 2) : 2;
                    bool en = mBehavEnabled ? GetBoolProp(mBehavEnabled, l, true) : true;
                    if (ltype == 1 && en) {
                        float lint = mLightGetIntensity ? GetFloatProp(mLightGetIntensity, l, 0.85f) : 0.85f;
                        if (lint > bestDirInt) {
                            bestDirInt = lint;
                            g_cachedDirLight = l;
                        }
                    }
                }
                if (!g_cachedDirLight && firstAny) {
                    g_cachedDirLight = firstAny;
                }
            }
        }
    }

    Color ambCol = mRsAmbient ? GetColorProp(mRsAmbient, nullptr, { 0.75f, 0.75f, 0.75f, 1.f }) : Color{ 0.75f, 0.75f, 0.75f, 1.f };
    bool fogOn = mRsFog ? GetBoolProp(mRsFog, nullptr, false) : false;
    Color fogCol = (fogOn && mRsFogColor) ? GetColorProp(mRsFogColor, nullptr, { 0.8f, 0.8f, 0.8f, 1.f }) : ambCol;

    Color bgCol{ 0.8f, 0.8f, 0.8f, 1.f };
    if (mCamMain) {
        Il2CppObject* cam = InvokeSafe(mCamMain, nullptr, nullptr);
        if (IsUnityObjectAlive(cam)) {
            if (mCamBgColor) bgCol = GetColorProp(mCamBgColor, cam, bgCol);
            if (mCompGetTr && mTrGetEuler) {
                Il2CppObject* camTr = InvokeSafe(mCompGetTr, cam, nullptr);
                if (IsUnityObjectAlive(camTr)) {
                    Vector3 ce = GetVec3Prop(mTrGetEuler, camTr, { 45.f, 0.f, 0.f });
                    fs.camPitchDeg = ce.x;
                    fs.camYawDeg = ce.y;
                    fs.camRollDeg = ce.z;
                }
            }
        }
    }

    Color sunCol{ 1.f, 1.f, 1.f, 1.f };
    float sunIntensity = 0.85f;
    bool hasSun = false;
    if (IsUnityObjectAlive(g_cachedDirLight)) {
        bool en = mBehavEnabled ? GetBoolProp(mBehavEnabled, g_cachedDirLight, true) : true;
        sunCol = mLightGetColor ? GetColorProp(mLightGetColor, g_cachedDirLight, sunCol) : sunCol;
        sunIntensity = en ? (mLightGetIntensity ? GetFloatProp(mLightGetIntensity, g_cachedDirLight, 0.85f) : 0.85f) : 0.0f;
        hasSun = true;
    }

    // Sample local Point / Spot lights near Hero so track-lit dark stages tint & illuminate the companion too
    float localR = 0.0f, localG = 0.0f, localB = 0.0f;
    if (fs.hasHeadWorldPos && mCompGetTr && mTrGetPos) {
        for (Il2CppObject* l : g_sceneLights) {
            if (!IsUnityObjectAlive(l)) continue;
            int ltype = mLightGetType ? GetIntProp(mLightGetType, l, 2) : 2;
            if (ltype == 1) continue;
            if (mBehavEnabled && !GetBoolProp(mBehavEnabled, l, true)) continue;
            float lint = mLightGetIntensity ? GetFloatProp(mLightGetIntensity, l, 1.0f) : 1.0f;
            if (lint <= 0.02f) continue;
            Il2CppObject* ltr = InvokeSafe(mCompGetTr, l, nullptr);
            if (!IsUnityObjectAlive(ltr)) continue;
            Il2CppObject* po = InvokeSafe(mTrGetPos, ltr, nullptr);
            if (!po) continue;
            Vector3 lpos = *reinterpret_cast<Vector3*>(Api().object_unbox(po));
            float range = mLightGetRange ? GetFloatProp(mLightGetRange, l, 14.0f) : 14.0f;
            float effRange = std::clamp(range, 6.0f, 80.0f) * 1.55f;
            float dx = fs.headWorldPos.x - lpos.x;
            float dy = fs.headWorldPos.y - lpos.y;
            float dz = fs.headWorldPos.z - lpos.z;
            float d = std::sqrt(dx * dx + dy * dy + dz * dz);
            if (d < effRange) {
                float att = 1.0f - (d / effRange);
                float w = att * att * std::clamp(lint, 0.0f, 2.5f);
                Color lc = mLightGetColor ? GetColorProp(mLightGetColor, l, { 1.f, 0.92f, 0.78f, 1.f }) : Color{ 1.f, 0.92f, 0.78f, 1.f };
                localR += lc.r * w;
                localG += lc.g * w;
                localB += lc.b * w;
            }
        }
    }

    Color skyRef = fogOn ? fogCol : bgCol;
    float sunScale = hasSun ? std::clamp(sunIntensity, 0.0f, 1.35f) : 0.85f;
    Color lit{
        std::min(1.4f, sunCol.r * sunScale * 0.46f + ambCol.r * 0.30f + skyRef.r * 0.20f + std::min(localR, 1.4f) * 0.72f),
        std::min(1.4f, sunCol.g * sunScale * 0.46f + ambCol.g * 0.30f + skyRef.g * 0.20f + std::min(localG, 1.4f) * 0.72f),
        std::min(1.4f, sunCol.b * sunScale * 0.46f + ambCol.b * 0.30f + skyRef.b * 0.20f + std::min(localB, 1.4f) * 0.72f),
        1.0f
    };

    float sceneLum = ColorLuma(lit);
    // Keep companion atmospheric & softly tinted by local lights in dark scenes without vanishing into pure black
    float brightness = 1.0f;
    if (sceneLum < 0.18f) {
        float t = std::clamp(sceneLum / 0.18f, 0.0f, 1.0f);
        brightness = 0.36f + 0.26f * std::sqrt(t);
    } else {
        float t = std::clamp((sceneLum - 0.18f) / 0.56f, 0.0f, 1.0f);
        brightness = 0.62f + 0.38f * t;
    }
    if (g_phase == RunPhase::PostClearModal && brightness < 0.68f) {
        brightness = 0.68f;
    }

    float maxCh = std::max({ lit.r, lit.g, lit.b, 0.001f });
    float hueR = std::clamp(lit.r / maxCh, 0.0f, 1.0f);
    float hueG = std::clamp(lit.g / maxCh, 0.0f, 1.0f);
    float hueB = std::clamp(lit.b / maxCh, 0.0f, 1.0f);
    constexpr float kTintMix = 0.48f;
    float tintR = ((1.0f - kTintMix) + kTintMix * hueR) * brightness;
    float tintG = ((1.0f - kTintMix) + kTintMix * hueG) * brightness;
    float tintB = ((1.0f - kTintMix) + kTintMix * hueB) * brightness;

    fs.envTint = {
        std::clamp(tintR, 0.26f, 1.05f),
        std::clamp(tintG, 0.26f, 1.05f),
        std::clamp(tintB, 0.26f, 1.05f),
        1.0f
    };
    fs.envBrightness = brightness;
    fs.hasEnvVisuals = true;
    g_lastEnvBrightness = brightness;
}

void PublishLevelCatalog(bool pushNow) {
    if (!mResFindAll || !g_lvlCls || !mLvlGetData) return;

    void* fArgs[1] = { Api().type_get_object(Api().class_get_type(g_lvlCls)) };
    auto* arr = reinterpret_cast<Il2CppArray*>(InvokeSafe(mResFindAll, nullptr, fArgs));
    if (!arr) return;
    uint32_t len = Api().array_length(arr);
    if (len == 0) return;

    Il2CppObject* lcc = nullptr;
    if (g_lccCls && mLccGetClicks) {
        void* cArgs[1] = { Api().type_get_object(Api().class_get_type(g_lccCls)) };
        auto* lccArr = reinterpret_cast<Il2CppArray*>(InvokeSafe(mResFindAll, nullptr, cArgs));
        if (lccArr && Api().array_length(lccArr) > 0) {
            lcc = reinterpret_cast<Il2CppObject**>(reinterpret_cast<uint8_t*>(lccArr) + 0x20)[0];
        }
    }

    auto** items = reinterpret_cast<Il2CppObject**>(reinterpret_cast<uint8_t*>(arr) + 0x20);
    std::unordered_set<std::string> seenKeys;
    std::string out = "{\"type\":\"level.catalog\",\"levels\":[";
    bool first = true;
    int count = 0;

    for (uint32_t i = 0; i < len; ++i) {
        Il2CppObject* lvl = items[i];
        if (!IsUnityObjectAlive(lvl)) continue;

        std::string title;
        std::string key = ReadLevelKeyAndTitle(lvl, title);
        if (key.empty() || !seenKeys.insert(key).second) continue;

        Il2CppObject* ld = InvokeSafe(mLvlGetData, lvl, nullptr);
        if (!ld) continue;

        bool permHide = false;
        if (fLvlPermHide) Api().field_get_value(lvl, fLvlPermHide, &permHide);
        int bestPct = mLdPercent ? std::clamp(GetIntProp(mLdPercent, ld, 0), 0, 100) : 0;
        if (permHide && bestPct == 0) continue;

        bool unlocked = mLdUnlocked ? GetBoolProp(mLdUnlocked, ld, false) : false;
        bool completed = mLdCompleted ? GetBoolProp(mLdCompleted, ld, false) : false;
        bool perfect = mLdPerfect ? GetBoolProp(mLdPerfect, ld, false) : false;
        int bestDiamonds = mLdDiamonds ? std::max(0, GetIntProp(mLdDiamonds, ld, 0)) : 0;
        int bestCrowns = mLdStars ? std::clamp(GetIntProp(mLdStars, ld, 0), 0, 3) : 0;

        auto cacheIt = g_catalogCache.find(key);
        CatalogStaticMeta meta;
        if (cacheIt != g_catalogCache.end()) {
            meta = cacheIt->second;
        } else {
            if (fLvlDiamondsList) {
                Il2CppObject* dList = nullptr;
                Api().field_get_value(lvl, fLvlDiamondsList, &dList);
                if (dList) {
                    Il2CppClass* listCls = Api().object_get_class(dList);
                    const MethodInfo* mCount = FindMethodUp(listCls, "get_Count", 0);
                    if (mCount) meta.totalDiamonds = std::max(0, GetIntProp(mCount, dList, 0));
                }
            }
            if (IsUnityObjectAlive(lcc) && mLccGetClicks) {
                void* gArgs[1] = { lvl };
                auto* clickArr = reinterpret_cast<Il2CppArray*>(InvokeSafe(mLccGetClicks, lcc, gArgs));
                if (clickArr) {
                    uint32_t clen = Api().array_length(clickArr);
                    meta.clicks = static_cast<int>(clen);
                    if (clen > 0) {
                        const float* raw = reinterpret_cast<const float*>(reinterpret_cast<uint8_t*>(clickArr) + 0x20);
                        float maxT = 0.0f;
                        for (uint32_t k = 0; k < clen; ++k) {
                            if (raw[k] > maxT) maxT = raw[k];
                        }
                        meta.durationSec = maxT;
                    }
                }
            }
            g_catalogCache[key] = meta;
        }

        if (!first) out += ",";
        first = false;
        char buf[512];
        snprintf(buf, sizeof(buf),
            "{\"level\":\"%s\",\"title\":\"%s\",\"unlocked\":%s,\"completed\":%s,\"perfect\":%s,"
            "\"best_percent\":%d,\"best_diamonds\":%d,\"total_diamonds\":%d,\"best_crowns\":%d,"
            "\"clicks\":%d,\"duration_sec\":%.1f}",
            JsonEscape(key).c_str(), JsonEscape(title).c_str(),
            unlocked ? "true" : "false", completed ? "true" : "false", perfect ? "true" : "false",
            bestPct, bestDiamonds, meta.totalDiamonds, bestCrowns, meta.clicks, meta.durationSec);
        out += buf;
        count++;
    }
    out += "]}";
    if (count > 0) {
        g_catalogSent = true;
        SetLevelCatalogJson(out, pushNow);
        Log("gameplay_tracker: published level catalog (%d levels)", count);
    }
}

void ResetRunSegments(float startAtTime) {
    for (auto& b : g_bursts) b.handled = (b.startTime < startAtTime + 0.5f);
    for (auto& s : g_straights) s.handled = (s.endTime < startAtTime + 1.5f);
    g_percentCues.clear();
    for (const auto& pc : GetLevelPercentCues(g_lvlKey, g_lvlTitle)) {
        g_percentCues.push_back({ pc.percent, pc.text, (pc.percent < g_prevPercent) });
    }
    if (startAtTime <= 0.1f) {
        g_turnTrace.clear();
        g_lastTurnTrackTime = -1.0f;
        g_lastTurnFrame = -1;
        g_lastSegSampleTime = -1.0f;
        g_segMaxDrift = 0.0f;
        g_segMaxDriftTime = 0.0f;
    }
    RefreshDiamondWatches(g_activeLevel, startAtTime);
}

void SpeakCategory(const std::string& category, const TemplateVars& vars, float dur = -1.0f) {
    bool isAutopilot = (g_effectivePlayMode == "autopilot");
    std::string txt = PickLine(vars.level, vars.levelTitle, category, vars, isAutopilot);
    if (!txt.empty()) {
        QueueSpeech(txt, dur, "local");
    }
}

void EmitExitIfNeeded() {
    if (g_lvlKey.empty()) return;
    if (g_activeLevel) {
        float nowUnscaled = mTimeUnscaled ? GetFloatProp(mTimeUnscaled, nullptr, 0.0f) : 0.0f;
        g_exitedLevels[g_activeLevel] = { nowUnscaled, false };
        g_justExitedLvlThisTick = g_activeLevel;
    }
    EmitKeyEvent("level.exit",
        "\"level\":\"" + JsonEscape(g_lvlKey) + "\",\"percent\":" + std::to_string(g_prevPercent) +
        ",\"play_mode\":\"" + JsonEscape(g_effectivePlayMode) + "\"");
    SetPreStartInputLock(false);
    ClearPlaybookScript(g_lvlKey);
    g_activeLevel = nullptr;
    g_lvlKey.clear();
    g_lvlTitle.clear();
    g_lvlRemixTitle.clear();
    g_lvlIsRemixOn = false;
    g_phase = RunPhase::Menu;
    g_nullLvlGraceTimer = 0.0f;
    g_runCrashEmitted = false;
    g_runClearEmitted = false;
    g_finishingClearWait = false;
    g_finishCrossedAt = -100.0f;
    g_sawNotPlayingAfterCrash = false;
    g_sawNotPlayingAfterClear = false;
    g_attemptsInLevel = 0;
    g_revivesInLevel = 0;
    g_reviveSyncUntil = -1.0f;
    g_modeLockedInRun = false;
    g_isPausedCached = false;
    g_scriptReadyForLvl = false;
    g_lastNotifiedScriptSeq = 0;
    g_autoStartedForVersion = 0;
    g_autoStartArmedForRevive = false;
    g_autoStartArmedForRetry = false;
    g_apBoundLevel = nullptr;
    g_apNextClickIdx = 0;
    g_apLastLevelTime = -1.0f;
    g_apTriggeredCount = 0;
    g_apGuideCursor = 0;
    g_apLastOnUpdateFrame = -1;
    g_pendingRetryInPostCrash = false;
    g_cachedGc = nullptr;
    g_guidePoints.clear();
    g_guideLineCount = 0;
    g_levelSpeed = 1.0f;
    g_turnTrace.clear();
    g_lastTurnTrackTime = -1.0f;
    g_lastTurnFrame = -1;
    g_lastSegSampleTime = -1.0f;
    g_segMaxDrift = 0.0f;
    g_segMaxDriftTime = 0.0f;
    g_cachedDirLight = nullptr;
    g_sceneLights.clear();
    g_lastEnvBrightness = 1.0f;
    g_recentClickUnscaled.clear();
    g_prevCrowns = 0;
    g_collectedStarMask = 0;
    g_liveRunCrowns = 0;
    g_checkpoints.clear();
    PublishStateSnapshotNow(false, 0, 0.0f, 0, 0);
    PublishLevelCatalog(true);
}

void EnterNewLevel(Il2CppObject* lvl, const std::string& key, const std::string& title, bool immediateStart) {
    EmitExitIfNeeded();

    g_activeLevel = lvl;
    g_lvlKey = key;
    std::string liveTitle;
    ReadLevelKeyAndTitle(lvl, liveTitle, &g_lvlRemixTitle, &g_lvlIsRemixOn);
    g_lvlTitle = liveTitle.empty() ? title : liveTitle;
    g_phase = RunPhase::ReadyToStart;
    g_nullLvlGraceTimer = 0.0f;
    g_runCrashEmitted = false;
    g_runClearEmitted = false;
    g_finishingClearWait = false;
    g_finishCrossedAt = -100.0f;
    g_sawNotPlayingAfterCrash = false;
    g_sawNotPlayingAfterClear = false;
    g_attemptsInLevel = 0;
    g_revivesInLevel = 0;
    g_reviveSyncUntil = -1.0f;
    g_modeLockedInRun = false;
    g_isPausedCached = false;
    g_scriptReadyForLvl = CopyPlaybookScriptSnapshot(g_lvlKey, g_execScript);
    g_lastNotifiedScriptSeq = g_scriptReadyForLvl ? g_execScript.versionSeq : 0;
    g_autoStartedForVersion = 0;
    g_autoStartArmedForRevive = false;
    g_autoStartArmedForRetry = false;
    g_apBoundLevel = nullptr;
    g_apNextClickIdx = 0;
    g_apLastLevelTime = -1.0f;
    g_apTriggeredCount = 0;
    g_apGuideCursor = 0;
    g_apLastOnUpdateFrame = -1;
    g_pendingRetryInPostCrash = false;
    g_cachedGc = nullptr;
    g_guidePoints.clear();
    g_guideLineCount = 0;
    g_levelSpeed = 1.0f;
    g_turnTrace.clear();
    g_lastTurnTrackTime = -1.0f;
    g_lastTurnFrame = -1;
    g_lastSegSampleTime = -1.0f;
    g_segMaxDrift = 0.0f;
    g_segMaxDriftTime = 0.0f;
    g_cachedDirLight = nullptr;
    g_sceneLights.clear();
    g_lastLightScanUnscaled = -10.0f;
    g_prevHeadValid = false;
    g_moodHappyUntil = -1.0f;
    g_moodFocusUntil = -1.0f;
    g_prevLvlTime = 0.0f;
    g_prevPercent = 0;
    g_prevDiamonds = 0;
    g_prevCrowns = 0;
    g_collectedStarMask = 0;
    g_liveRunCrowns = 0;
    g_prevDirection = -999;
    g_recentClickUnscaled.clear();

    AnalyzeClickTimeline(lvl);
    ExtractGuidePath(lvl);
    if (g_guidePoints.size() >= 8) {
        size_t lccCount = g_clickTimes.size();
        std::vector<float> guideTimes;
        guideTimes.reserve(g_guidePoints.size());
        for (const auto& gp : g_guidePoints) {
            if (gp.timeSec >= 0.0f) guideTimes.push_back(gp.timeSec);
        }
        if (!guideTimes.empty()) {
            g_clickTimes = std::move(guideTimes);
            RebuildBurstAndStraightSegments();
            if (g_clickTimes.size() != lccCount) {
                Log("gameplay_tracker: click timeline switched to HintTapField (%zu pts vs LCC %zu pts) for '%s'",
                    g_clickTimes.size(), lccCount, g_lvlKey.c_str());
            }
        }
    }
    ExtractSavePoints(lvl);
    ResetRunSegments(0.0f);

    float durSec = g_clickTimes.empty() ? 0.0f : g_clickTimes.back();
    auto appendFloatArr = [](const std::vector<float>& vals, const char* fmt, size_t maxItems) {
        std::string out = "[";
        char tbuf[32];
        size_t limit = std::min(vals.size(), maxItems);
        for (size_t i = 0; i < limit; ++i) {
            if (i > 0) out += ",";
            snprintf(tbuf, sizeof(tbuf), fmt, vals[i]);
            out += tbuf;
        }
        out += "]";
        return out;
    };

    std::vector<float> burstStarts;
    std::string burstRanges = "[";
    for (size_t i = 0; i < g_bursts.size(); ++i) {
        if (i < 24) burstStarts.push_back(g_bursts[i].startTime);
        if (i > 0) burstRanges += ",";
        char bbuf[96];
        snprintf(bbuf, sizeof(bbuf), "{\"start\":%.2f,\"end\":%.2f,\"count\":%d}",
            g_bursts[i].startTime, g_bursts[i].endTime, g_bursts[i].clickCount);
        burstRanges += bbuf;
    }
    burstRanges += "]";

    std::string straightRanges = "[";
    for (size_t i = 0; i < g_straights.size(); ++i) {
        if (i > 0) straightRanges += ",";
        char sbuf[80];
        snprintf(sbuf, sizeof(sbuf), "{\"start\":%.2f,\"end\":%.2f}",
            g_straights[i].startTime, g_straights[i].endTime);
        straightRanges += sbuf;
    }
    straightRanges += "]";

    std::vector<float> diaTimes;
    for (const auto& d : g_diamonds) {
        if (d.diamTime >= 0.0f) diaTimes.push_back(d.diamTime);
    }
    std::sort(diaTimes.begin(), diaTimes.end());

    std::vector<const GuidePoint*> enterBreaks;
    int enterBreakCount = 0;
    for (const auto& gp : g_guidePoints) {
        if (gp.hasJumpBreak) {
            enterBreakCount++;
            if (enterBreaks.size() < 12) enterBreaks.push_back(&gp);
        }
    }
    std::string guideBreaksJson = "[";
    for (size_t i = 0; i < enterBreaks.size(); ++i) {
        if (i > 0) guideBreaksJson += ",";
        char jbuf[128];
        snprintf(jbuf, sizeof(jbuf), "{\"idx\":%d,\"time\":%.3f,\"dy\":%.2f,\"dist\":%.2f}",
            enterBreaks[i]->index, enterBreaks[i]->timeSec, enterBreaks[i]->jumpGapDy, enterBreaks[i]->jumpGapDist);
        guideBreaksJson += jbuf;
    }
    guideBreaksJson += "]";

    std::string burstTimesJson = appendFloatArr(burstStarts, "%.1f", 24);
    std::string clickTimesJson = appendFloatArr(g_clickTimes, "%.3f", 1200);
    std::string diaTimesJson = appendFloatArr(diaTimes, "%.2f", 32);
    std::string cpJson = appendFloatArr(g_checkpoints, "%.2f", 16);

    std::string payload =
        "\"level\":\"" + JsonEscape(g_lvlKey) + "\","
        "\"level_title\":\"" + JsonEscape(g_lvlTitle) + "\","
        "\"remix_title\":\"" + JsonEscape(g_lvlRemixTitle) + "\","
        "\"is_remix\":" + std::string(g_lvlIsRemixOn ? "true" : "false") + ","
        "\"clicks\":" + std::to_string(g_clickTimes.size()) + ","
        "\"bursts\":" + std::to_string(g_bursts.size()) + ","
        "\"straights\":" + std::to_string(g_straights.size()) + ",";
    char dbuf[192];
    snprintf(dbuf, sizeof(dbuf), "\"duration_sec\":%.1f,\"level_speed\":%.3f,\"guide_points\":%zu,\"guide_break_count\":%d,",
        durSec, g_levelSpeed, g_guidePoints.size(), enterBreakCount);
    payload += dbuf;
    payload += "\"total_diamonds\":" + std::to_string(g_diamonds.size()) + ","
               "\"burst_times\":" + burstTimesJson + ","
               "\"burst_ranges\":" + burstRanges + ","
               "\"straight_ranges\":" + straightRanges + ","
               "\"guide_breaks\":" + guideBreaksJson + ","
               "\"click_times\":" + clickTimesJson + ","
               "\"diamond_times\":" + diaTimesJson + ","
               "\"checkpoints\":" + cpJson + ","
               "\"play_mode\":\"" + JsonEscape(g_effectivePlayMode) + "\"";
    EmitKeyEvent("level.enter", payload);
    if (g_effectivePlayMode == "autopilot" && !g_scriptReadyForLvl) {
        QueueSpeech(
            IsEnglish()
                ? ("Entered [" + g_lvlTitle + "], reading Guide Path & preparing Playbook~")
                : (u8"进入【" + g_lvlTitle + u8"】，正在读谱写通关秘籍~"),
            3.4f, "local", "focus");
    }
    PublishStateSnapshotNow(true, 0, 0.0f, 0, 0);
    (void)immediateStart;
}

std::string ClassifyDeathReason(Il2CppObject* heroObj, std::string& outSoundName) {
    outSoundName = "unknown";
    if (!IsUnityObjectAlive(heroObj)) return "mistake";

    int soundVal = -1;
    std::string killedByClass = "null";
    if (mHeroKilledBy) {
        Il2CppObject* kh = InvokeSafe(mHeroKilledBy, heroObj, nullptr);
        if (IsUnityObjectAlive(kh)) {
            Il2CppClass* khCls = Api().object_get_class ? Api().object_get_class(kh) : nullptr;
            if (khCls && Api().class_get_name) killedByClass = Api().class_get_name(khCls);
            Il2CppObject* khComp = nullptr;
            if (khCls == g_killHarCls) {
                khComp = kh;
            } else if (khCls == g_goCls && g_killHarCls) {
                if (mGoGetComp) {
                    void* gcArgs[1] = { Api().type_get_object(Api().class_get_type(g_killHarCls)) };
                    khComp = InvokeSafe(mGoGetComp, kh, gcArgs);
                }
                if (!IsUnityObjectAlive(khComp)) {
                    const MethodInfo* mGetInChild = FindMethodUp(g_goCls, "GetComponentInChildren", 1);
                    if (mGetInChild) {
                        void* gcArgs[1] = { Api().type_get_object(Api().class_get_type(g_killHarCls)) };
                        khComp = InvokeSafe(mGetInChild, kh, gcArgs);
                    }
                }
                if (!IsUnityObjectAlive(khComp)) {
                    const MethodInfo* mGetInParent = FindMethodUp(g_goCls, "GetComponentInParent", 1);
                    if (mGetInParent) {
                        void* gcArgs[1] = { Api().type_get_object(Api().class_get_type(g_killHarCls)) };
                        khComp = InvokeSafe(mGetInParent, kh, gcArgs);
                    }
                }
            }
            if (IsUnityObjectAlive(khComp) && fKillSound) {
                Api().field_get_value(khComp, fKillSound, &soundVal);
            }
        }
    }
    if (soundVal == 0) outSoundName = "NONE";
    else if (soundVal == 1) outSoundName = "WATER";
    else if (soundVal == 2) outSoundName = "HIT";

    bool usePhys = mHeroUsePhysics ? GetBoolProp(mHeroUsePhysics, heroObj, false) : false;
    bool touching = mHeroTouchingBg ? GetBoolProp(mHeroTouchingBg, heroObj, true) : true;
    Vector3 vel{ 0.f, 0.f, 0.f };
    if (mHeroVelocity) {
        if (Il2CppObject* vo = InvokeSafe(mHeroVelocity, heroObj, nullptr)) {
            vel = *reinterpret_cast<Vector3*>(Api().object_unbox(vo));
        }
    }

    Log("gameplay_tracker: HeroKilled diag -> killedBy=%s, killSound=%s(%d), usePhys=%d, touchingBg=%d, vel=(%.2f, %.2f, %.2f)",
        killedByClass.c_str(), outSoundName.c_str(), soundVal, usePhys ? 1 : 0, touching ? 1 : 0, vel.x, vel.y, vel.z);

    if (soundVal == 1) return "water";
    if (soundVal == 2) return "hit_obstacle";
    if (!touching && (usePhys || vel.y < -0.45f)) return "fall";
    if (soundVal == 0) return "hazard";
    return "mistake";
}

bool TryGetHeadPosition(Il2CppObject* gc, Vector3& outPos) {
    if (!IsUnityObjectAlive(gc)) return false;

    auto tryCompTr = [&](Il2CppObject* comp, const MethodInfo* getTrMethod) -> bool {
        if (!IsUnityObjectAlive(comp) || !mTrGetPos) return false;
        Il2CppObject* tr = getTrMethod ? InvokeSafe(getTrMethod, comp, nullptr)
            : (mCompGetTr ? InvokeSafe(mCompGetTr, comp, nullptr) : nullptr);
        if (!IsUnityObjectAlive(tr)) return false;
        if (Il2CppObject* posObj = InvokeSafe(mTrGetPos, tr, nullptr)) {
            Vector3 p = *reinterpret_cast<Vector3*>(Api().object_unbox(posObj));
            if (std::fabs(p.x) + std::fabs(p.y) + std::fabs(p.z) > 0.001f) {
                outPos = p;
                return true;
            }
        }
        return false;
    };

    // Prefer live moving HeroObject transform (moves continuously every frame, unlike corner-anchored LineContainer)
    if (fGcHeroObj) {
        Il2CppObject* hero = nullptr;
        Api().field_get_value(gc, fGcHeroObj, &hero);
        if (tryCompTr(hero, mHeroGetTrans)) return true;
        if (IsUnityObjectAlive(hero) && fHeroHead && mGoGetComp) {
            Il2CppObject* headGo = nullptr;
            Api().field_get_value(hero, fHeroHead, &headGo);
            if (IsUnityObjectAlive(headGo) && g_trCls && Api().class_get_type && Api().type_get_object) {
                void* args[1] = { Api().type_get_object(Api().class_get_type(g_trCls)) };
                Il2CppObject* hTr = InvokeSafe(mGoGetComp, headGo, args);
                if (IsUnityObjectAlive(hTr) && mTrGetPos) {
                    if (Il2CppObject* po = InvokeSafe(mTrGetPos, hTr, nullptr)) {
                        Vector3 p = *reinterpret_cast<Vector3*>(Api().object_unbox(po));
                        if (std::fabs(p.x) + std::fabs(p.y) + std::fabs(p.z) > 0.001f) {
                            outPos = p;
                            return true;
                        }
                    }
                }
            }
        }
    }

    auto tryLineContainer = [&](FieldInfo* fLc) -> bool {
        if (!fLc || !mLineHeadPos) return false;
        Il2CppObject* lc = nullptr;
        Api().field_get_value(gc, fLc, &lc);
        if (!IsUnityObjectAlive(lc)) return false;
        if (Il2CppObject* posObj = InvokeSafe(mLineHeadPos, lc, nullptr)) {
            Vector3 p = *reinterpret_cast<Vector3*>(Api().object_unbox(posObj));
            if (std::fabs(p.x) + std::fabs(p.y) + std::fabs(p.z) > 0.001f) {
                outPos = p;
                return true;
            }
        }
        return false;
    };

    if (tryLineContainer(fGcLineCont)) return true;
    if (tryLineContainer(fGcLineContAlt)) return true;

    Il2CppObject* tr = nullptr;
    if (fGcTransform) Api().field_get_value(gc, fGcTransform, &tr);
    if (!IsUnityObjectAlive(tr) && mCompGetTr) tr = InvokeSafe(mCompGetTr, gc, nullptr);
    if (IsUnityObjectAlive(tr) && mTrGetPos) {
        if (Il2CppObject* posObj = InvokeSafe(mTrGetPos, tr, nullptr)) {
            outPos = *reinterpret_cast<Vector3*>(Api().object_unbox(posObj));
            return true;
        }
    }
    return false;
}

void HandleHotkeys() {
    HWND fg = GetForegroundWindow();
    DWORD fgPid = 0;
    if (fg) GetWindowThreadProcessId(fg, &fgPid);
    if (fgPid != GetCurrentProcessId()) {
        g_prevF7 = g_prevF8 = g_prevF9 = g_prevF10 = false;
        return;
    }

    bool f7 = (GetAsyncKeyState(VK_F7) & 0x8000) != 0;
    if (f7 && !g_prevF7) {
        const CompanionConfig& cfg = GetConfig();
        if (!CanChangeModeNow()) {
            ShowSpeechBubble(Loc(u8"局内已锁定游玩模式，请先退出到选关后再切换！", "Play mode is locked during an active run—exit to menu first!"), 2.8f);
        } else if (g_effectivePlayMode != "autopilot" && !IsWsBridgeConnected()) {
            ShowSpeechBubble(Loc(u8"桌宠未连线，暂无法启用伴侣代玩，将保持离线陪玩模式～", "Coopanion is offline—Autopilot requires a live connection; staying in Companion mode."), 3.0f);
        } else if (!cfg.autopilotRiskAccepted) {
            ShowSpeechBubble(Loc(u8"请先在 Coopanion 面板确认【代玩存档污染与作弊风险】后再开启！", "Please accept the Autopilot save & fairness disclosure in Coopanion WebUI first!"), 3.2f);
        } else {
            std::string nextMode = (g_effectivePlayMode == "autopilot") ? "companion" : "autopilot";
            UpdateAndSavePlayModeConfig(nextMode, true);
        }
    }
    g_prevF7 = f7;

    bool autopilotLockedPlaying = (g_effectivePlayMode == "autopilot" && g_phase == RunPhase::Playing && !g_isPausedCached);

    bool f8 = (GetAsyncKeyState(VK_F8) & 0x8000) != 0;
    if (f8 && !g_prevF8 && !autopilotLockedPlaying) {
        ToggleCompanionVisible();
        if (IsCompanionVisible()) {
            TemplateVars tv{ g_lvlKey, g_lvlTitle, g_prevPercent, g_prevLvlTime, g_prevDiamonds, g_prevCrowns };
            std::string msg = PickLine(g_lvlKey, g_lvlTitle, "greeting", tv);
            ShowSpeechBubble(msg.empty() ? Loc(u8"我回来啦！", "I am back!") : msg, 2.5f);
        }
    }
    g_prevF8 = f8;

    bool f9 = (GetAsyncKeyState(VK_F9) & 0x8000) != 0;
    if (f9 && !g_prevF9 && !autopilotLockedPlaying) {
        TemplateVars tv{ g_lvlKey, g_lvlTitle, g_prevPercent, g_prevLvlTime, g_prevDiamonds, g_prevCrowns };
        std::string msg = g_activeLevel
            ? (IsEnglish()
                ? ("Playing [" + (g_lvlTitle.empty() ? g_lvlKey : g_lvlTitle) + "] · " + std::to_string(g_prevPercent) + "%")
                : (u8"正在《" + (g_lvlTitle.empty() ? g_lvlKey : g_lvlTitle) + u8"》中～ 当前进度 " + std::to_string(g_prevPercent) + "%"))
            : PickLine("", "", "greeting", tv);
        QueueSpeech(msg.empty() ? Loc(u8"状态在线，随时准备出发！", "Companion online—ready whenever you are!") : msg, 3.0f, "local");
    }
    g_prevF9 = f9;

    bool f10 = (GetAsyncKeyState(VK_F10) & 0x8000) != 0;
    if (f10 && !g_prevF10 && !autopilotLockedPlaying) {
        CyclePreviewMood();
    }
    g_prevF10 = f10;
}

CompanionMood ComputeGameplayBaseMood(float lvlTime, float unscaledTime) {
    if (g_phase == RunPhase::PostClearModal || g_finishingClearWait) {
        return CompanionMood::Celebrate;
    }
    if (g_phase != RunPhase::Playing) {
        g_moodHappyUntil = -1.0f;
        g_moodFocusUntil = -1.0f;
        return CompanionMood::Normal;
    }
    const CompanionConfig& cfg = GetConfig();

    // Check active high-tempo burst / climax segment
    bool inBurst = false;
    for (const auto& b : g_bursts) {
        if (lvlTime >= b.startTime - 0.3f && lvlTime <= b.endTime + 1.25f) {
            inBurst = true;
            break;
        }
    }

    while (!g_recentClickUnscaled.empty() && unscaledTime - g_recentClickUnscaled.front() > 1.5f) {
        g_recentClickUnscaled.pop_front();
    }
    if (inBurst || g_recentClickUnscaled.size() >= 4) {
        g_moodHappyUntil = std::max(g_moodHappyUntil, unscaledTime + 1.8f);
        return CompanionMood::Happy;
    }
    if (unscaledTime < g_moodHappyUntil) {
        return CompanionMood::Happy;
    }

    // Lookahead window right before a burst -> Focus (with 1.0s hold to prevent chatter)
    for (const auto& b : g_bursts) {
        if (lvlTime >= b.startTime - cfg.lookaheadSec && lvlTime < b.startTime - 0.3f) {
            g_moodFocusUntil = std::max(g_moodFocusUntil, unscaledTime + 1.0f);
            return CompanionMood::Focus;
        }
    }
    if (unscaledTime < g_moodFocusUntil) {
        return CompanionMood::Focus;
    }
    return CompanionMood::Normal;
}

} // namespace

void InitGameplayTracker() {
    if (g_trackerReady) return;
    if (!CacheReflection()) {
        Log("gameplay_tracker: reflection incomplete, retrying later");
        return;
    }
    TryInstallHooks();
    InitCompanionUI();
    g_trackerReady = true;

    EmitKeyEvent("companion.ready", "\"version\":\"0.5.1\",\"stage\":\"phase5\"");
    Log("gameplay_tracker: Phase 5 ready (Guide Extractor + OnUpdate Sync + Speed Clock + One-Life Drift Backtrace)");
}

void ShutdownGameplayTracker() {
    ShutdownCompanionUI();
    if (InterlockedCompareExchange(&g_mhInited, 0, 0) == 1) {
        MH_DisableHook(MH_ALL_HOOKS);
        MH_Uninitialize();
        InterlockedExchange(&g_mhInited, 0);
    }
}

void TickGameplayTracker() {
    if (!g_trackerReady) {
        InitGameplayTracker();
        if (!g_trackerReady) return;
    }

    int frame = GetIntProp(mTimeFrameCount, nullptr, -1);
    if (frame >= 0 && frame == g_lastFrameCount) return;
    g_lastFrameCount = frame;

    PollReloadConfigs();
    HandleHotkeys();

    float unscaledTime = GetFloatProp(mTimeUnscaled, nullptr, 0.0f);
    float unscaledDt = GetFloatProp(mTimeUnscaledDt, nullptr, 0.016f);

    if (!g_welcomeShown && g_welcomeAtUnscaled < 0.0f && unscaledTime > 0.5f) {
        g_welcomeAtUnscaled = unscaledTime + 1.5f;
    }
    if (!g_welcomeShown && g_welcomeAtUnscaled > 0.0f && unscaledTime >= g_welcomeAtUnscaled) {
        g_welcomeShown = true;
        TemplateVars tv;
        std::string g = PickLine("", "", "greeting", tv);
        if (!g.empty()) QueueSpeech(g, 3.8f, "local");
    }

    if (!g_catalogSent && unscaledTime > 1.2f) {
        PublishLevelCatalog(true);
    }

    LONG clicks = InterlockedExchange(&g_hookClickPulse, 0);
    LONG blockedPulses = InterlockedExchange(&g_blockedManualPulses, 0);
    if (blockedPulses > 0 && (unscaledTime - g_blockedInputNoticeAt >= 4.0f)) {
        g_blockedInputNoticeAt = unscaledTime;
        QueueSpeech(Loc(u8"代玩锁定中！中途仅可按 ESC 或点暂停退出，手动转向已禁用～", "Autopilot locked! Press ESC or Pause to exit; manual turns disabled."), 2.8f, "local", "focus");
    }

    // Automatic offline safety fallback + mode sync:
    // If Coopanion disconnects or exits while in Autopilot (including while waiting for a Playbook!),
    // immediately fall back to Companion mode so controls unlock and local lines keep running.
    {
        const CompanionConfig& curCfg = GetConfig();
        bool offlineFallback = ShouldFallbackAutopilotToCompanion(1500, 3000);
        if (offlineFallback) {
            if (g_effectivePlayMode == "autopilot" || curCfg.playMode == "autopilot") {
                bool wasAutopilot = (g_effectivePlayMode == "autopilot");
                g_effectivePlayMode = "companion";
                g_modeLockedInRun = false;
                SetPreStartInputLock(false);
                g_autoStartArmedForRetry = false;
                g_autoStartArmedForRevive = false;
                g_pendingRetryInPostCrash = false;
                g_autopilotAllowStartOnce = false;
                UpdateAndSavePlayModeConfig("companion", curCfg.autopilotRiskAccepted);
                Log("gameplay_tracker: Coopanion offline -> fallback autopilot -> companion (phase=%d, active=%d)",
                    static_cast<int>(g_phase), g_activeLevel ? 1 : 0);
                if (wasAutopilot) {
                    QueueSpeech(
                        Loc(u8"桌宠连接已断开，已自动切回离线陪玩模式，本地台词继续陪你玩~",
                            "Coopanion disconnected—fell back to offline Companion mode with local cue lines~"),
                        3.6f, "local", "normal");
                }
                PublishStateSnapshotNow(IsUnityObjectAlive(g_activeLevel), g_prevPercent, g_prevLvlTime, g_prevDiamonds, g_prevCrowns);
            }
        } else {
            std::string desiredMode = (curCfg.playMode == "autopilot" && curCfg.autopilotRiskAccepted)
                ? "autopilot" : "companion";
            if (CanChangeModeNow()) {
                g_modeLockedInRun = false;
                if (desiredMode != g_effectivePlayMode) {
                    g_effectivePlayMode = desiredMode;
                    Log("gameplay_tracker: switched play mode -> %s", g_effectivePlayMode.c_str());
                    QueueSpeech(
                        g_effectivePlayMode == "autopilot"
                            ? Loc(u8"已切到【伴侣自己玩】！开跑后将锁定操作且正常写存档~",
                                  "Switched to Companion Autopilot! Controls lock during run and saves count.")
                            : Loc(u8"已切回【角落陪玩】模式～",
                                  "Switched back to Companion Watch mode."),
                        3.0f,
                        "local",
                        g_effectivePlayMode == "autopilot" ? "focus" : "normal");
                    PublishStateSnapshotNow(IsUnityObjectAlive(g_activeLevel), g_prevPercent, g_prevLvlTime, g_prevDiamonds, g_prevCrowns);
                }
            } else {
                g_modeLockedInRun = true;
            }
        }
    }

    // Drain hook lifecycle signals
    Il2CppObject* hookExitLvl = g_hookExitLvl;
    g_hookExitLvl = nullptr;
    Il2CppObject* hookLoadLvl = g_hookLoadLvl;
    g_hookLoadLvl = nullptr;
    Il2CppObject* hookInitLvl = g_hookInitLvl;
    g_hookInitLvl = nullptr;
    Il2CppObject* hookUnloadLvl = g_hookUnloadLvl;
    g_hookUnloadLvl = nullptr;
    bool hookMenuBack = g_hookMenuBackFired;
    g_hookMenuBackFired = false;
    bool hookRepeat = g_hookRepeatFired;
    g_hookRepeatFired = false;
    bool hookReviveSame = (g_activeLevel && g_hookReviveLvl == g_activeLevel);
    g_justExitedLvlThisTick = nullptr;

    auto isLvlActiveInScene = [&](Il2CppObject* lv) -> bool {
        if (!IsUnityObjectAlive(lv)) return false;
        if (mCompGetGo && mGoActiveInHier) {
            Il2CppObject* go = InvokeSafe(mCompGetGo, lv, nullptr);
            if (!IsUnityObjectAlive(go) || !GetBoolProp(mGoActiveInHier, go, false)) {
                return false;
            }
        }
        if (mBehavEnabled && !GetBoolProp(mBehavEnabled, lv, true)) {
            return false;
        }
        return true;
    };

    // Explicit return-to-menu / ExitLevel / UnloadResources exit (works in PostClearModal & beats Unity object linger!)
    if (g_activeLevel) {
        bool activeLive = IsUnityObjectAlive(g_activeLevel);
        bool activePlaying = (activeLive && mLvlIsPlaying) ? GetBoolProp(mLvlIsPlaying, g_activeLevel, false) : false;
        bool activeInited = (activeLive && mLvlIsInited) ? GetBoolProp(mLvlIsInited, g_activeLevel, false) : false;
        bool activeCanStart = (activeLive && mLvlCanStart) ? GetBoolProp(mLvlCanStart, g_activeLevel, false) : false;
        bool activeRes = (activeLive && mLvlResLoaded) ? GetBoolProp(mLvlResLoaded, g_activeLevel, false) : false;
        bool activeScene = isLvlActiveInScene(g_activeLevel);

        bool retryOrReenter = hookRepeat || hookReviveSame ||
            (hookInitLvl == g_activeLevel) || (hookLoadLvl == g_activeLevel) || (g_hookStartLvl == g_activeLevel);
        bool clearGuardDone = (g_phase != RunPhase::PostClearModal) || ((unscaledTime - g_clearUnscaledTime) >= 0.35f);
        bool crashGuardDone = (g_phase != RunPhase::PostCrashModal) || ((unscaledTime - g_crashUnscaledTime) >= 0.35f);
        // Crash/Clear/Revive modals call LevelBase.ExitLevel() and clear IsInited/CanStart while keeping level active=1, res=1;
        // do NOT treat modal ExitLevel as leaving to Menu unless menuBack fires or level actually deactivates/unloads.
        bool modalPhase = (g_phase == RunPhase::PostCrashModal || g_phase == RunPhase::PostClearModal);
        bool levelDeactivatedOrUnloaded = (!activeLive || !activeScene || !activeRes);

        bool unloadActiveExit = (hookUnloadLvl == g_activeLevel && !retryOrReenter && clearGuardDone && crashGuardDone &&
            (modalPhase
                ? levelDeactivatedOrUnloaded
                : (!activePlaying && (!activeScene || !activeRes || (!activeInited && !activeCanStart)))));

        bool exitHookActiveExit = (hookExitLvl == g_activeLevel && !retryOrReenter &&
            !activePlaying && clearGuardDone && crashGuardDone &&
            (modalPhase
                ? levelDeactivatedOrUnloaded
                : (g_phase == RunPhase::ReadyToStart ||
                   (g_phase == RunPhase::Playing && (!activeScene || !activeRes || (!activeInited && !activeCanStart))))));

        if (hookMenuBack || unloadActiveExit || exitHookActiveExit) {
            Log("gameplay_tracker: exit '%s' (phase=%d, menuBack=%d, unload=%d, exitHook=%d, active=%d, inited=%d, cs=%d, res=%d)",
                g_lvlKey.c_str(), static_cast<int>(g_phase),
                hookMenuBack ? 1 : 0, unloadActiveExit ? 1 : 0, exitHookActiveExit ? 1 : 0,
                activeScene ? 1 : 0, activeInited ? 1 : 0, activeCanStart ? 1 : 0, activeRes ? 1 : 0);
            ClearEventMood();
            EmitExitIfNeeded();
        }
    }

    // Prune dead exited pointers & release guard ONLY on genuine LoadLevel / Init / StartLevel / IsPlaying
    for (auto it = g_exitedLevels.begin(); it != g_exitedLevels.end(); ) {
        if (!IsUnityObjectAlive(it->first)) {
            it = g_exitedLevels.erase(it);
        } else {
            ++it;
        }
    }
    auto clearExitGuardIfReentering = [&](Il2CppObject* lv, const char* reason) {
        if (!IsUnityObjectAlive(lv) || lv == g_justExitedLvlThisTick) return;
        if (g_exitedLevels.erase(lv) > 0) {
            std::string t;
            std::string k = ReadLevelKeyAndTitle(lv, t);
            Log("gameplay_tracker: cleared exit guard for '%s' via %s", k.c_str(), reason);
        }
    };
    clearExitGuardIfReentering(hookInitLvl, "Init");
    clearExitGuardIfReentering(hookLoadLvl, "LoadLevel");
    clearExitGuardIfReentering(g_hookStartLvl, "StartLevel");

    // Resolve live GameCharacter & active/pre-start LevelBase (supports immediate level entry at Init/PreStart!)
    Il2CppObject* gc = mPcCurrent ? InvokeSafe(mPcCurrent, nullptr, nullptr) : nullptr;
    if (!IsUnityObjectAlive(gc) && mGcInstance) gc = InvokeSafe(mGcInstance, nullptr, nullptr);
    Il2CppObject* gcLvl = nullptr;
    if (IsUnityObjectAlive(gc) && fGcLevel) {
        Api().field_get_value(gc, fGcLevel, &gcLvl);
    }

    auto isPlayableCandidate = [&](Il2CppObject* lv) -> bool {
        if (!IsUnityObjectAlive(lv)) return false;
        std::string tmpTitle;
        std::string k = ReadLevelKeyAndTitle(lv, tmpTitle);
        if (k.empty() || k == "Coming_Soon") return false;
        bool pl = mLvlIsPlaying ? GetBoolProp(mLvlIsPlaying, lv, false) : false;
        if (pl && lv != g_justExitedLvlThisTick) {
            clearExitGuardIfReentering(lv, "IsPlaying");
        }
        if (g_exitedLevels.count(lv)) {
            return false;
        }
        bool inited = mLvlIsInited ? GetBoolProp(mLvlIsInited, lv, false) : false;
        bool cs = mLvlCanStart ? GetBoolProp(mLvlCanStart, lv, false) : false;
        bool activeScene = isLvlActiveInScene(lv);
        return pl || lv == hookInitLvl || lv == g_hookStartLvl || ((inited || cs) && activeScene);
    };

    Il2CppObject* resolvedLvl = nullptr;
    if (IsUnityObjectAlive(hookInitLvl) && hookInitLvl != g_activeLevel && isPlayableCandidate(hookInitLvl)) {
        resolvedLvl = hookInitLvl;
    }

    if (!IsUnityObjectAlive(resolvedLvl) && mResFindAll && g_lvlCls) {
        void* fArgs[1] = { Api().type_get_object(Api().class_get_type(g_lvlCls)) };
        if (auto* arr = reinterpret_cast<Il2CppArray*>(InvokeSafe(mResFindAll, nullptr, fArgs))) {
            uint32_t len = Api().array_length(arr);
            auto** items = reinterpret_cast<Il2CppObject**>(reinterpret_cast<uint8_t*>(arr) + 0x20);
            Il2CppObject* bestInited = nullptr;
            int bestScore = -1;
            for (uint32_t i = 0; i < len; ++i) {
                Il2CppObject* lv = items[i];
                if (!IsUnityObjectAlive(lv)) continue;
                bool pl = mLvlIsPlaying ? GetBoolProp(mLvlIsPlaying, lv, false) : false;
                if (pl && lv != g_justExitedLvlThisTick) {
                    clearExitGuardIfReentering(lv, "IsPlaying");
                }
                if ((lv == hookUnloadLvl || lv == hookExitLvl) && !pl) continue;
                if (g_exitedLevels.count(lv)) {
                    bool activeScene = isLvlActiveInScene(lv);
                    bool resOk = mLvlResLoaded ? GetBoolProp(mLvlResLoaded, lv, false) : false;
                    if (!activeScene || !resOk) {
                        g_exitedLevels[lv].sawInactiveOrUnloaded = true;
                    }
                    continue;
                }
                std::string tmpTitle;
                std::string k = ReadLevelKeyAndTitle(lv, tmpTitle);
                if (k.empty() || k == "Coming_Soon") continue;
                if (pl) {
                    resolvedLvl = lv;
                    break;
                }
                bool inited = mLvlIsInited ? GetBoolProp(mLvlIsInited, lv, false) : false;
                bool cs = mLvlCanStart ? GetBoolProp(mLvlCanStart, lv, false) : false;
                bool resOk = mLvlResLoaded ? GetBoolProp(mLvlResLoaded, lv, false) : false;
                bool activeScene = isLvlActiveInScene(lv);
                if (lv == g_hookStartLvl || lv == hookInitLvl || (lv == hookLoadLvl && resOk) ||
                    ((inited || cs) && activeScene)) {
                    int score = 0;
                    if (lv == g_hookStartLvl) score += 1000;
                    if (lv == hookInitLvl) score += 600;
                    if (lv == hookLoadLvl) score += 400;
                    if (resOk) score += 300;
                    if (cs) score += 200;
                    if (inited) score += 50;
                    if (lv == g_activeLevel) score += 120; // Hysteresis prevents A<->B transition ping-pong
                    if (score > bestScore) {
                        bestScore = score;
                        bestInited = lv;
                    }
                }
            }
            if (!IsUnityObjectAlive(resolvedLvl)) resolvedLvl = bestInited;
        }
    }

    if (!IsUnityObjectAlive(resolvedLvl) && IsUnityObjectAlive(gcLvl)) {
        if ((gcLvl == g_activeLevel && !g_exitedLevels.count(gcLvl) && !g_justExitedLvlThisTick && isLvlActiveInScene(gcLvl)) ||
            isPlayableCandidate(gcLvl)) {
            resolvedLvl = gcLvl;
        }
    }
    if (!IsUnityObjectAlive(resolvedLvl) && IsUnityObjectAlive(g_hookStartLvl) && isPlayableCandidate(g_hookStartLvl)) {
        resolvedLvl = g_hookStartLvl;
    }
    if (!IsUnityObjectAlive(resolvedLvl) && IsUnityObjectAlive(g_activeLevel) &&
        !g_exitedLevels.count(g_activeLevel) && !g_justExitedLvlThisTick &&
        g_activeLevel != hookUnloadLvl && g_activeLevel != hookExitLvl &&
        (g_phase == RunPhase::PostClearModal ||
         (isLvlActiveInScene(g_activeLevel) &&
          (g_phase == RunPhase::PostCrashModal ||
           GetBoolProp(mLvlIsInited, g_activeLevel, false) || GetBoolProp(mLvlCanStart, g_activeLevel, false))))) {
        resolvedLvl = g_activeLevel;
    }

    // Handle level lifecycle & PostCrash Retry modal rebinding WITHOUT false level.enter!
    if (IsUnityObjectAlive(resolvedLvl)) {
        g_nullLvlGraceTimer = 0.0f;
        std::string newTitle;
        std::string newKey = ReadLevelKeyAndTitle(resolvedLvl, newTitle);
        bool resolvedPlaying = GetBoolProp(mLvlIsPlaying, resolvedLvl, false);

        if (!g_activeLevel) {
            if (!newKey.empty() && newKey != "Coming_Soon") {
                EnterNewLevel(resolvedLvl, newKey, newTitle, resolvedPlaying);
            }
        } else if (resolvedLvl != g_activeLevel) {
            if (!newKey.empty() && newKey == g_lvlKey &&
                (g_phase == RunPhase::PostCrashModal || g_phase == RunPhase::PostClearModal || !resolvedPlaying)) {
                // Dancing Line rebuilt the same level instance behind the Retry/Revive/GameOver modal!
                // Silently rebind g_activeLevel so we preserve session history and armed revive/retry flags.
                g_activeLevel = resolvedLvl;
                RefreshDiamondWatches(g_activeLevel, 0.0f);
                Log("gameplay_tracker: silently rebound '%s' after reset/modal (phase=%d)",
                    g_lvlKey.c_str(), static_cast<int>(g_phase));
            } else if (!newKey.empty() && newKey != "Coming_Soon") {
                EnterNewLevel(resolvedLvl, newKey, newTitle, resolvedPlaying);
            }
        }
    } else if (g_activeLevel) {
        // Level destroyed/unloaded/deactivated -> confirm exit to menu quickly
        g_nullLvlGraceTimer += std::clamp(unscaledDt, 0.001f, 0.05f);
        float exitThreshold = (hookUnloadLvl != nullptr || (hookExitLvl != nullptr && g_phase != RunPhase::PostCrashModal)) ? 0.15f : 0.35f;
        if (g_nullLvlGraceTimer >= exitThreshold) {
            ClearEventMood();
            EmitExitIfNeeded();
        }
    }

    if (!IsUnityObjectAlive(gc) && IsUnityObjectAlive(g_activeLevel) && mLvlHaracter) {
        gc = InvokeSafe(mLvlHaracter, g_activeLevel, nullptr);
    }

    bool isPlaying = false;
    bool isPaused = false;
    bool canStart = false;
    float lvlTime = 0.0f;
    float trackTime = 0.0f;
    int pct = g_prevPercent;
    int diamonds = g_prevDiamonds;
    int crowns = g_prevCrowns;
    int effectiveCrowns = g_prevCrowns;

    if (IsUnityObjectAlive(g_activeLevel)) {
        isPlaying = GetBoolProp(mLvlIsPlaying, g_activeLevel, false);
        canStart = mLvlCanStart ? GetBoolProp(mLvlCanStart, g_activeLevel, false) : true;
        bool pauseStatus = mLvlGetPauseStatus ? GetBoolProp(mLvlGetPauseStatus, g_activeLevel, false) : false;
        float timeScale = mTimeScale ? GetFloatProp(mTimeScale, nullptr, 1.0f) : 1.0f;
        isPaused = pauseStatus || (g_phase == RunPhase::Playing && isPlaying && timeScale <= 0.05f);
        lvlTime = GetFloatProp(mLvlCurTime, g_activeLevel, 0.0f);
        g_cachedGc = gc;
        trackTime = GetTrackTime(g_activeLevel, gc, lvlTime);
        pct = std::clamp(GetIntProp(mLvlPercent, g_activeLevel, 0), 0, 100);
        diamonds = GetIntProp(mLvlDiamonds, g_activeLevel, 0);
        crowns = GetIntProp(mLvlCrowns, g_activeLevel, 0);
        effectiveCrowns = std::clamp(std::max(crowns, g_liveRunCrowns), 0, 3);

        if (g_guidePoints.empty() && !g_lvlKey.empty() && isPlaying) {
            ExtractGuidePath(g_activeLevel);
        }

        if (g_diamonds.empty() && fLvlDiamondsList) {
            g_diamondRescanTimer += unscaledDt;
            if (g_diamondRescanTimer >= 0.8f) {
                g_diamondRescanTimer = 0.0f;
                RefreshDiamondWatches(g_activeLevel, trackTime);
            }
        }

        // Sync Playbook executable timeline from WebSocket
        g_scriptReadyForLvl = CopyPlaybookScriptSnapshot(g_lvlKey, g_execScript);
        if (g_scriptReadyForLvl && g_execScript.versionSeq != g_lastNotifiedScriptSeq) {
            g_lastNotifiedScriptSeq = g_execScript.versionSeq;
            Log("autopilot: playbook ready '%s' rev=%d steps=%zu autoStart=%d",
                g_lvlKey.c_str(), g_execScript.revision, g_execScript.steps.size(),
                GetConfig().autopilotAutoStart ? 1 : 0);
            if (g_effectivePlayMode == "autopilot") {
                if (GetConfig().autopilotAutoStart) {
                    QueueSpeech(std::string(Loc(u8"秘籍 v", "Script v")) + std::to_string(g_execScript.revision) +
                        Loc(u8" 已就绪（", " ready (") + std::to_string(g_execScript.steps.size()) +
                        Loc(u8" 拍），准备自动发车！", " beats), auto-starting soon!"), 2.8f, "local", "happy");
                } else {
                    QueueSpeech(std::string(Loc(u8"秘籍 v", "Script v")) + std::to_string(g_execScript.revision) +
                        Loc(u8" 写好了（", " ready (") + std::to_string(g_execScript.steps.size()) +
                        Loc(u8" 拍），点屏幕就能发车啦！", " beats), click the screen to start!"), 4.0f, "local", "happy");
                }
            }
            PublishStateSnapshotNow(true, pct, trackTime, diamonds, effectiveCrowns);
        }

        // Handle companion remote exec_control commands on Unity main thread
        auto findFirstActiveUi = [&](Il2CppClass* cls) -> Il2CppObject* {
            if (!cls || !mResFindAll || !mCompGetGo || !mGoActiveInHier) return nullptr;
            void* a[1] = { Api().type_get_object(Api().class_get_type(cls)) };
            auto* arr = reinterpret_cast<Il2CppArray*>(InvokeSafe(mResFindAll, nullptr, a));
            if (!arr) return nullptr;
            uint32_t n = Api().array_length(arr);
            auto** items = reinterpret_cast<Il2CppObject**>(reinterpret_cast<uint8_t*>(arr) + 0x20);
            for (uint32_t i = 0; i < n; ++i) {
                Il2CppObject* obj = items[i];
                if (!IsUnityObjectAlive(obj)) continue;
                Il2CppObject* go = InvokeSafe(mCompGetGo, obj, nullptr);
                if (IsUnityObjectAlive(go) && GetBoolProp(mGoActiveInHier, go, false)) {
                    return obj;
                }
            }
            return nullptr;
        };

        ExecControlCmd ec;
        while (PopExecControl(ec)) {
            Log("gameplay_tracker: exec_control '%s' phase=%d playing=%d canStart=%d",
                ec.action.c_str(), static_cast<int>(g_phase), isPlaying ? 1 : 0, canStart ? 1 : 0);
            if (ec.action == "start") {
                if (!isPlaying && canStart && mLvlStartLevel) {
                    g_autopilotAllowStartOnce = true;
                    InvokeSafe(mLvlStartLevel, g_activeLevel, nullptr);
                    g_autopilotAllowStartOnce = false;
                    g_autoStartArmedForRevive = false;
                    g_autoStartArmedForRetry = false;
                    g_pendingRetryInPostCrash = false;
                    isPlaying = GetBoolProp(mLvlIsPlaying, g_activeLevel, isPlaying);
                }
            } else if (ec.action == "pause") {
                if (isPlaying && !isPaused && mLvlPauseLevel) {
                    InvokeSafe(mLvlPauseLevel, g_activeLevel, nullptr);
                }
            } else if (ec.action == "resume") {
                if (mLvlResumeLevel && (isPaused || !isPlaying)) {
                    if (g_lvlResumeTakesBool) {
                        bool b = false;
                        void* a[1] = { &b };
                        InvokeSafe(mLvlResumeLevel, g_activeLevel, a);
                    } else if (g_lvlResumeTakesFloat) {
                        float delay = 0.0f;
                        void* a[1] = { &delay };
                        InvokeSafe(mLvlResumeLevel, g_activeLevel, a);
                    } else {
                        InvokeSafe(mLvlResumeLevel, g_activeLevel, nullptr);
                    }
                }
            } else if (ec.action == "revive") {
                if (g_effectivePlayMode == "autopilot") {
                    Log("gameplay_tracker: ignored exec_control 'revive' (autopilot one-life mode)");
                } else if (g_phase == RunPhase::PostCrashModal && mLvlOnRevive) {
                    g_autoStartArmedForRevive = true;
                    InvokeSafe(mLvlOnRevive, g_activeLevel, nullptr);
                    canStart = mLvlCanStart ? GetBoolProp(mLvlCanStart, g_activeLevel, false) : canStart;
                }
            } else if (ec.action == "retry") {
                if (Il2CppObject* btn = findFirstActiveUi(g_repeatBtnCls)) {
                    if (mRepeatLvl) {
                        g_pendingRetryInPostCrash = false;
                        g_autoStartArmedForRetry = GetConfig().autopilotAutoStart;
                        InvokeSafe(mRepeatLvl, btn, nullptr);
                    }
                } else if (g_phase == RunPhase::PostCrashModal || g_phase == RunPhase::PostClearModal) {
                    g_pendingRetryInPostCrash = true;
                    Log("gameplay_tracker: exec_control retry -> waiting for RepeatLevelButton");
                } else {
                    Log("gameplay_tracker: exec_control retry -> no active RepeatLevelButton");
                }
            } else if (ec.action == "exit_to_menu") {
                g_pendingRetryInPostCrash = false;
                if (Il2CppObject* pbtn = findFirstActiveUi(g_pauseBackCls)) {
                    if (mPauseBack) InvokeSafe(mPauseBack, pbtn, nullptr);
                } else if (Il2CppObject* lbtn = findFirstActiveUi(g_pickMenuCls)) {
                    if (mPickBack) InvokeSafe(mPickBack, lbtn, nullptr);
                } else if (Il2CppObject* ubtn = findFirstActiveUi(g_unlockedPanelCls)) {
                    if (mUnlockedHome) InvokeSafe(mUnlockedHome, ubtn, nullptr);
                }
            }
        }

        if (g_pendingRetryInPostCrash && (g_phase == RunPhase::PostCrashModal || g_phase == RunPhase::PostClearModal)) {
            if (Il2CppObject* btn = findFirstActiveUi(g_repeatBtnCls)) {
                if (mRepeatLvl) {
                    g_pendingRetryInPostCrash = false;
                    g_autoStartArmedForRetry = GetConfig().autopilotAutoStart;
                    InvokeSafe(mRepeatLvl, btn, nullptr);
                    Log("gameplay_tracker: triggered deferred RepeatLevelButton");
                }
            }
        } else if (g_phase != RunPhase::PostCrashModal && g_phase != RunPhase::PostClearModal) {
            g_pendingRetryInPostCrash = false;
        }

        // Pre-start manual-start lock (only in autopilot while connected, Ready/CanStart==1, and script not ready yet)
        bool shouldPreStartLock = (g_effectivePlayMode == "autopilot" &&
            IsWsBridgeConnected() &&
            g_phase == RunPhase::ReadyToStart && !isPlaying && canStart && !g_scriptReadyForLvl);
        SetPreStartInputLock(shouldPreStartLock, Loc(u8"秘籍编写中，先锁住发车键~", "Writing script, start input locked."));
        LONG preBlockPulses = InterlockedExchange(&g_blockedPreStartPulses, 0);
        if (preBlockPulses > 0 && (unscaledTime - g_preStartNoticeAt >= 2.8f)) {
            g_preStartNoticeAt = unscaledTime;
            QueueSpeech(Loc(u8"等我先把通关秘籍写完再开跑呀~ (正在规划路线)",
                            "Hold on while I finish writing the route script~"), 2.8f, "local", "focus");
        }

        // Auto-start when autopilotAutoStart is ON (or after exec_control retry in autopilot; revive only in companion)
        bool wantAutoStartReady = (GetConfig().autopilotAutoStart &&
            g_phase == RunPhase::ReadyToStart &&
            g_autoStartedForVersion != g_execScript.versionSeq);
        bool wantArmedFollowup = (g_effectivePlayMode != "autopilot" && g_autoStartArmedForRevive) || g_autoStartArmedForRetry;
        if (g_effectivePlayMode == "autopilot" && !isPlaying && canStart && g_scriptReadyForLvl &&
            (wantAutoStartReady || wantArmedFollowup) && mLvlStartLevel) {
            if (wantAutoStartReady) g_autoStartedForVersion = g_execScript.versionSeq;
            g_autoStartArmedForRevive = false;
            g_autoStartArmedForRetry = false;
            g_autopilotAllowStartOnce = true;
            InvokeSafe(mLvlStartLevel, g_activeLevel, nullptr);
            g_autopilotAllowStartOnce = false;
            isPlaying = GetBoolProp(mLvlIsPlaying, g_activeLevel, isPlaying);
            Log("autopilot: auto-started '%s' (rev=%d, phase=%d)",
                g_lvlKey.c_str(), g_execScript.revision, static_cast<int>(g_phase));
        }
    } else {
        SetPreStartInputLock(false);
        g_scriptReadyForLvl = false;
    }
    g_isPausedCached = isPaused;

    bool hookStartFired = (g_hookStartLvl != nullptr);
    g_hookStartLvl = nullptr;
    bool hookReviveFired = (g_hookReviveLvl != nullptr);
    g_hookReviveLvl = nullptr;

    if (g_phase == RunPhase::PostCrashModal && !isPlaying) {
        g_sawNotPlayingAfterCrash = true;
    }
    if (g_phase == RunPhase::PostClearModal && !isPlaying) {
        g_sawNotPlayingAfterClear = true;
    }

    // Detect starting a real run (first start, Retry from PostCrash/PostClear, or Checkpoint Revive!)
    bool enteredPlay = false;
    bool isRevive = false;
    if (IsUnityObjectAlive(g_activeLevel) && g_phase != RunPhase::Playing) {
        if (g_phase == RunPhase::PostCrashModal) {
            if (hookReviveFired) {
                enteredPlay = true;
                isRevive = true;
            } else if (hookStartFired && isPlaying) {
                enteredPlay = true;
                isRevive = false;
            } else if (isPlaying && (unscaledTime - g_crashUnscaledTime > 0.40f)) {
                if (lvlTime < g_prevLvlTime - 1.5f) {
                    enteredPlay = true;
                    isRevive = (lvlTime >= 1.5f);
                } else if (g_sawNotPlayingAfterCrash) {
                    enteredPlay = true;
                    isRevive = (lvlTime >= 1.5f);
                }
            }
        } else if (g_phase == RunPhase::PostClearModal) {
            // Same +9ms guard after CompleteLevel: ignore linger IsPlaying during finish animation!
            if (hookStartFired && isPlaying) {
                enteredPlay = true;
            } else if (isPlaying && (unscaledTime - g_clearUnscaledTime > 0.50f)) {
                if (lvlTime < g_prevLvlTime - 1.5f || (g_sawNotPlayingAfterClear && lvlTime < 2.0f)) {
                    enteredPlay = true;
                }
            }
        } else if (isPlaying) {
            enteredPlay = true;
            isRevive = false;
        }
    } else if (IsUnityObjectAlive(g_activeLevel) && isPlaying && hookStartFired && lvlTime < 0.8f && g_prevLvlTime > 1.5f) {
        enteredPlay = true;
    }

    if (enteredPlay) {
        g_phase = RunPhase::Playing;
        g_modeLockedInRun = true;
        g_runCrashEmitted = false;
        g_runClearEmitted = false;
        g_finishingClearWait = false;
        g_finishCrossedAt = -100.0f;
        g_autoStartArmedForRevive = false;
        g_autoStartArmedForRetry = false;
        g_pendingRetryInPostCrash = false;
        g_sawNotPlayingAfterCrash = false;
        g_sawNotPlayingAfterClear = false;
        SetPreStartInputLock(false);
        if (!isRevive) {
            g_attemptsInLevel++;
            g_collectedStarMask = 0;
            g_liveRunCrowns = std::clamp(crowns, 0, 3);
            effectiveCrowns = g_liveRunCrowns;
        } else {
            g_revivesInLevel++;
        }
        g_prevDiamonds = diamonds;
        g_prevCrowns = effectiveCrowns;
        g_prevPercent = pct;
        g_recentClickUnscaled.clear();
        g_moodHappyUntil = -1.0f;
        g_moodFocusUntil = -1.0f;
        g_prevHeadValid = false;
        g_revivedHoldoffUntil = isRevive ? (unscaledTime + 0.50f) : (unscaledTime + 0.15f);
        g_reviveSyncUntil = isRevive ? (unscaledTime + 0.25f) : -1.0f;
        g_apBoundLevel = g_activeLevel;
        g_apLastLevelTime = -1.0f;
        g_apTriggeredCount = 0;
        g_apGuideCursor = 0;
        Vector3 startHeadPos{ 0.f, 0.f, 0.f };
        bool hasStartHead = IsUnityObjectAlive(gc) && TryGetHeadPosition(gc, startHeadPos);
        if (g_guidePoints.empty()) {
            ExtractGuidePath(g_activeLevel);
        } else if (!isRevive && hasStartHead) {
            float minStartDist = 1e9f;
            size_t checkN = std::min<size_t>(4, g_guidePoints.size());
            for (size_t gi = 0; gi < checkN; ++gi) {
                float d = std::hypot(startHeadPos.x - g_guidePoints[gi].worldPos.x,
                                     startHeadPos.z - g_guidePoints[gi].worldPos.z);
                if (d < minStartDist) minStartDist = d;
            }
            if (minStartDist > 4.0f) {
                Log("guide_path: StartLevel head=(%.2f,%.2f,%.2f) is %.2fu from guide[0..%zu], re-extracting '%s'",
                    startHeadPos.x, startHeadPos.y, startHeadPos.z, minStartDist, checkN, g_lvlKey.c_str());
                ExtractGuidePath(g_activeLevel);
                float afterDist = 1e9f;
                size_t checkAfter = std::min<size_t>(4, g_guidePoints.size());
                for (size_t gi = 0; gi < checkAfter; ++gi) {
                    float d = std::hypot(startHeadPos.x - g_guidePoints[gi].worldPos.x,
                                         startHeadPos.z - g_guidePoints[gi].worldPos.z);
                    if (d < afterDist) afterDist = d;
                }
                Log("guide_path: post-StartLevel '%s' pts=%zu afterDist=%.2fu (before=%.2fu)",
                    g_lvlKey.c_str(), g_guidePoints.size(), afterDist, minStartDist);
            }
        }
        if (!isRevive && hasStartHead && !g_guidePoints.empty() && g_guidePoints[0].timeSec >= 0.25f) {
            float dx0 = g_guidePoints[0].worldPos.x - startHeadPos.x;
            float dz0 = g_guidePoints[0].worldPos.z - startHeadPos.z;
            float dy0 = std::fabs(g_guidePoints[0].worldPos.y - startHeadPos.y);
            float len0 = std::hypot(dx0, dz0);
            float maxExpected0 = 3.0f + g_guidePoints[0].timeSec * 24.0f;
            if (len0 >= 1.5f && len0 <= std::min(45.0f, maxExpected0) && dy0 <= 2.5f) {
                g_guidePoints[0].segDirX = dx0 / len0;
                g_guidePoints[0].segDirZ = dz0 / len0;
                g_guidePoints[0].segLenXZ = len0;
                g_guidePoints[0].hasSegDir = true;
            }
        }
        MoveApIndexToTime(isRevive ? trackTime : 0.0f);
        ClearEventMood();
        ResetRunSegments(isRevive ? trackTime : 0.0f);

        if (!isRevive) {
            EmitKeyEvent("level.start",
                "\"level\":\"" + JsonEscape(g_lvlKey) + "\",\"level_title\":\"" + JsonEscape(g_lvlTitle) +
                "\",\"attempt\":" + std::to_string(g_attemptsInLevel) +
                ",\"play_mode\":\"" + JsonEscape(g_effectivePlayMode) + "\"");
            if (g_effectivePlayMode == "autopilot" && g_attemptsInLevel == 1) {
                if ((!g_scriptReadyForLvl || g_execScript.steps.empty()) && g_clickTimes.empty()) {
                    QueueSpeech(Loc(u8"这关没有写好秘籍也没找到参考时间表呀！",
                                    "No script or reference chart found for this level!"), 3.5f, "local", "shock");
                } else {
                    TemplateVars tv{ g_lvlKey, g_lvlTitle, pct, trackTime, diamonds, effectiveCrowns };
                    SpeakCategory("level_start", tv, 3.2f);
                }
            } else if (GetConfig().localReactionBubbles && g_attemptsInLevel == 1) {
                TemplateVars tv{ g_lvlKey, g_lvlTitle, pct, trackTime, diamonds, effectiveCrowns };
                SpeakCategory("level_start", tv);
            }
        } else {
            char rbuf[512];
            snprintf(rbuf, sizeof(rbuf),
                "\"level\":\"%s\",\"level_title\":\"%s\",\"percent\":%d,\"time\":%.2f,"
                "\"diamonds\":%d,\"crowns\":%d,\"attempt\":%d,\"revives\":%d,\"play_mode\":\"%s\"",
                JsonEscape(g_lvlKey).c_str(), JsonEscape(g_lvlTitle).c_str(),
                pct, trackTime, diamonds, effectiveCrowns, g_attemptsInLevel, g_revivesInLevel,
                JsonEscape(g_effectivePlayMode).c_str());
            EmitKeyEvent("level.revive", rbuf);
            Log("gameplay_tracker: revived mid-run #%d at %d%% (%.2fs, diamonds=%d, crowns=%d, hookRevive=%d)",
                g_revivesInLevel, pct, trackTime, diamonds, effectiveCrowns, hookReviveFired ? 1 : 0);
        }
        PublishStateSnapshotNow(true, pct, trackTime, diamonds, effectiveCrowns);
    }

    // Fallback Autopilot tick ONLY when Hook_LvlOnUpdate didn't already run on this frame
    int curFrame = mTimeFrameCount ? GetIntProp(mTimeFrameCount, nullptr, -1) : -1;
    if (g_effectivePlayMode == "autopilot" && g_phase == RunPhase::Playing && isPlaying && !isPaused) {
        if (curFrame != g_apLastOnUpdateFrame && (unscaledTime - g_apLastOnUpdateUnscaled) > 0.035f) {
            TickAutopilot(g_activeLevel, gc, trackTime, unscaledDt);
        }
        clicks += InterlockedExchange(&g_hookClickPulse, 0);
    }

    // Track head pos, rhythmic bounce, per-turn trace, lighting, and corridor drift sampling
    TrackerFrameState fs;
    fs.inLevel = IsUnityObjectAlive(g_activeLevel);
    fs.isPlaying = (g_phase == RunPhase::Playing) && isPlaying;
    fs.isPaused = isPaused;
    fs.isAutopilot = (g_effectivePlayMode == "autopilot");
    fs.timeSec = trackTime;
    fs.dtSec = unscaledDt;
    fs.unscaledTimeSec = unscaledTime;

    bool beatTriggeredThisFrame = false;
    if (IsUnityObjectAlive(gc)) {
        fs.hasHeadWorldPos = TryGetHeadPosition(gc, fs.headWorldPos);
        if (mGcDirection) {
            int dir = GetIntProp(mGcDirection, gc, 0);
            fs.direction = dir;
            if (fs.isPlaying && g_prevDirection != -999 && dir != g_prevDirection) {
                beatTriggeredThisFrame = true;
            }
            g_prevDirection = dir;
        }
    }
    SampleEnvironmentVisuals(unscaledTime, fs);
    if (fs.isPlaying && (clicks > 0 || beatTriggeredThisFrame)) {
        TriggerBeatBounce(0);
        g_recentClickUnscaled.push_back(unscaledTime);
        if (curFrame != g_lastTurnFrame && (trackTime - g_lastTurnTrackTime > 0.045f)) {
            float hSpd = (IsUnityObjectAlive(gc) && mGcHeroSpeed) ? GetFloatProp(mGcHeroSpeed, gc, 0.0f) : 0.0f;
            RecordTurnTrace(-1, trackTime, -1.0f, fs.headWorldPos, fs.hasHeadWorldPos, fs.direction, hSpd, curFrame);
        }
    }
    if (fs.isPlaying && fs.hasHeadWorldPos) {
        UpdateSegmentDriftSample(trackTime, fs.headWorldPos);
    }

    // Consume key gameplay events
    if (IsUnityObjectAlive(g_activeLevel)) {
        TemplateVars tv{ g_lvlKey, g_lvlTitle, pct, trackTime, diamonds, effectiveCrowns };

        // 1. Complete / Clear — wait for LevelBase.CompleteLevel() after crossing 100% (NO 3rd-crown assumption!)
        bool hookCleared = (g_hookCompleteLvl == g_activeLevel);
        g_hookCompleteLvl = nullptr;
        if (fs.isPlaying && pct >= 100 && !g_finishingClearWait && !g_runClearEmitted && !g_runCrashEmitted) {
            g_finishingClearWait = true;
            g_finishCrossedAt = unscaledTime;
            SetEventMood(CompanionMood::Celebrate, 5.0f);
            Log("gameplay_tracker: reached 100%% in '%s', waiting for CompleteLevel() (crowns=%d dia=%d)",
                g_lvlKey.c_str(), effectiveCrowns, diamonds);
        }
        bool fallbackClearWaitDone = g_finishingClearWait && !g_runClearEmitted && !g_runCrashEmitted &&
            ((unscaledTime - g_finishCrossedAt >= 6.5f) || (!isPlaying && (unscaledTime - g_finishCrossedAt >= 1.5f)));
        if ((hookCleared || fallbackClearWaitDone) && !g_runClearEmitted && !g_runCrashEmitted) {
            g_runClearEmitted = true;
            g_finishingClearWait = false;
            g_phase = RunPhase::PostClearModal;
            g_clearUnscaledTime = unscaledTime;
            g_sawNotPlayingAfterClear = !isPlaying;

            int reportCrowns = std::clamp(hookCleared ? std::max({ g_hookCompleteCrowns, crowns, effectiveCrowns }) : std::max(crowns, effectiveCrowns), 0, 3);
            g_liveRunCrowns = reportCrowns;
            effectiveCrowns = reportCrowns;
            tv.crowns = reportCrowns;
            int reportDia = std::max(0, hookCleared ? std::max(g_hookCompleteDiamonds, diamonds) : diamonds);
            int reportPct = hookCleared ? g_hookCompletePercent : std::max(pct, 100);

            // Flush any tail-end diamond that was just passed right before the finish portal
            // (and on zero-revive runs, any remaining uncollected diamond)
            std::string clearDriftJson = BuildDriftJsonFragment(true);
            for (auto& dw : g_diamonds) {
                if (dw.handled || !IsUnityObjectAlive(dw.obj)) continue;
                if (!dw.wasNear && g_revivesInLevel > 0) continue;
                bool isCol = false;
                if (mDbIsCollected) {
                    const MethodInfo* vm = Api().object_get_virtual_method ? Api().object_get_virtual_method(dw.obj, mDbIsCollected) : mDbIsCollected;
                    isCol = GetBoolProp(vm ? vm : mDbIsCollected, dw.obj, false);
                }
                if (!isCol) {
                    dw.handled = true;
                    char dbuf[512];
                    snprintf(dbuf, sizeof(dbuf),
                        "\"level\":\"%s\",\"percent\":%d,\"time\":%.2f,\"diamond_idx\":%d,\"diamonds\":%d,\"min_dist\":%.2f",
                        JsonEscape(g_lvlKey).c_str(), reportPct, trackTime, dw.index, reportDia,
                        dw.minDist < 1000.0f ? dw.minDist : -1.0f);
                    std::string dep = std::string(dbuf) + ",\"drift\":" + clearDriftJson;
                    EmitKeyEvent("diamond.missed", dep);
                }
            }

            Log("gameplay_tracker: clear '%s' hookCrowns=%d liveCrowns=%d hookDia=%d liveDia=%d revives=%d",
                g_lvlKey.c_str(), g_hookCompleteCrowns, crowns, g_hookCompleteDiamonds, diamonds, g_revivesInLevel);

            SetEventMood(CompanionMood::Celebrate, 5.0f);
            char fbuf[1024];
            snprintf(fbuf, sizeof(fbuf),
                "\"level\":\"%s\",\"level_title\":\"%s\",\"percent\":%d,\"time\":%.2f,\"diamonds\":%d,"
                "\"total_diamonds\":%zu,\"crowns\":%d,\"attempt\":%d,\"revives\":%d,\"play_mode\":\"%s\"",
                JsonEscape(g_lvlKey).c_str(), JsonEscape(g_lvlTitle).c_str(),
                reportPct, trackTime, reportDia, g_diamonds.size(), reportCrowns, g_attemptsInLevel, g_revivesInLevel,
                JsonEscape(g_effectivePlayMode).c_str());
            std::string completePayload = std::string(fbuf) + ",\"drift\":" + clearDriftJson;
            EmitKeyEvent("level.complete", completePayload);
            PublishStateSnapshotNow(true, reportPct, trackTime, reportDia, reportCrowns);
            PublishLevelCatalog(true);
        }

        // 2. Crash / Death
        bool hookCrashed = (g_hookCrashLvl != nullptr);
        Il2CppObject* crashedHero = g_hookCrashHero;
        g_hookCrashLvl = nullptr;
        g_hookCrashHero = nullptr;
        if (hookCrashed && !g_runCrashEmitted && !g_runClearEmitted) {
            if (trackTime <= 0.05f && g_prevLvlTime > 0.2f) trackTime = g_prevLvlTime;
            tv.timeSec = trackTime;
            g_runCrashEmitted = true;
            g_phase = RunPhase::PostCrashModal;
            g_crashUnscaledTime = unscaledTime;
            g_sawNotPlayingAfterCrash = !isPlaying;
            TriggerCrashShake();
            SetEventMood(CompanionMood::Shock, 3.8f);

            std::string killSoundName;
            std::string reason = ClassifyDeathReason(crashedHero, killSoundName);
            std::string driftJson = BuildDriftJsonFragment(true);
            char fbuf[1024];
            snprintf(fbuf, sizeof(fbuf),
                "\"level\":\"%s\",\"level_title\":\"%s\",\"percent\":%d,\"time\":%.2f,"
                "\"diamonds\":%d,\"total_diamonds\":%zu,\"crowns\":%d,"
                "\"attempt\":%d,\"revives\":%d,\"reason\":\"%s\",\"kill_sound\":\"%s\",\"play_mode\":\"%s\"",
                JsonEscape(g_lvlKey).c_str(), JsonEscape(g_lvlTitle).c_str(), pct, trackTime,
                diamonds, g_diamonds.size(), effectiveCrowns,
                g_attemptsInLevel, g_revivesInLevel,
                JsonEscape(reason).c_str(), JsonEscape(killSoundName).c_str(),
                JsonEscape(g_effectivePlayMode).c_str());
            std::string crashPayload = std::string(fbuf) + ",\"drift\":" + driftJson;
            EmitKeyEvent("player.crash", crashPayload);
            PublishStateSnapshotNow(true, pct, trackTime, diamonds, effectiveCrowns);
            if (GetConfig().localReactionBubbles) SpeakCategory("crash", tv, 3.4f);
        }

        // 3. Diamond collected
        bool hookDia = (g_hookDiamondLvl != nullptr);
        g_hookDiamondLvl = nullptr;
        if (!hookDia && unscaledTime < g_reviveSyncUntil) {
            g_prevDiamonds = diamonds;
        } else if ((hookDia || (fs.isPlaying && diamonds > g_prevDiamonds)) && !g_runCrashEmitted) {
            int reportDia = std::max(diamonds, g_prevDiamonds + 1);
            tv.diamonds = reportDia;
            SetEventMood(CompanionMood::Celebrate, 2.0f);
            char fbuf[512];
            snprintf(fbuf, sizeof(fbuf),
                "\"level\":\"%s\",\"percent\":%d,\"time\":%.2f,\"diamonds\":%d",
                JsonEscape(g_lvlKey).c_str(), pct, trackTime, reportDia);
            EmitKeyEvent("diamond.collected", fbuf);
            if (GetConfig().localGameplayCues) SpeakCategory("diamond_collected", tv, 2.4f);
            g_prevDiamonds = reportDia;
        }

        // 4. Crown / Star collected (Dancing Line keeps mLvlCrowns=0 until 100%, so track live StarReached count!)
        bool hookCrown = (g_hookCrownLvl != nullptr);
        int crownArg = g_hookCrownArg;
        g_hookCrownLvl = nullptr;
        g_hookCrownArg = 0;
        if (!hookCrown && unscaledTime < g_reviveSyncUntil) {
            g_prevCrowns = effectiveCrowns;
        } else {
            bool emitCrown = false;
            if (hookCrown) {
                bool isNewStar = (crownArg < 0 || crownArg >= 16) || ((g_collectedStarMask & (1u << crownArg)) == 0);
                if (crownArg >= 0 && crownArg < 16) {
                    g_collectedStarMask |= (1u << crownArg);
                }
                if (isNewStar) {
                    int bitCount = 0;
                    for (int b = 0; b < 16; ++b) {
                        if (g_collectedStarMask & (1u << b)) bitCount++;
                    }
                    g_liveRunCrowns = std::clamp(std::max({ g_liveRunCrowns + 1, bitCount, crowns }), 0, 3);
                    emitCrown = true;
                }
            } else if (fs.isPlaying && pct < 99 && crowns > effectiveCrowns) {
                // Fallback only mid-run before 99%; at finish settlement DL jumps mLvlCrowns 0->3 at once
                g_liveRunCrowns = std::clamp(crowns, 0, 3);
                emitCrown = true;
            }
            if (emitCrown && !g_runCrashEmitted && !g_runClearEmitted) {
                effectiveCrowns = g_liveRunCrowns;
                tv.crowns = effectiveCrowns;
                SetEventMood(CompanionMood::Celebrate, 2.8f);
                char fbuf[512];
                snprintf(fbuf, sizeof(fbuf),
                    "\"level\":\"%s\",\"percent\":%d,\"time\":%.2f,\"crowns\":%d,\"star_id\":%d",
                    JsonEscape(g_lvlKey).c_str(), pct, trackTime, effectiveCrowns, crownArg);
                EmitKeyEvent("crown.collected", fbuf);
                if (GetConfig().localGameplayCues) SpeakCategory("crown_collected", tv, 2.8f);
                g_prevCrowns = effectiveCrowns;
            }
        }

        // 5. While actively playing: cues, lookahead, diamond miss detector
        if (fs.isPlaying && !g_runCrashEmitted && !g_runClearEmitted) {
            const CompanionConfig& cfg = GetConfig();

            if (g_effectivePlayMode != "autopilot") {
                for (auto& pc : g_percentCues) {
                    if (!pc.handled && pct >= pc.percent) {
                        pc.handled = true;
                        if (cfg.localGameplayCues && unscaledTime - g_lastWarningTime >= 1.5f) {
                            g_lastWarningTime = unscaledTime;
                            QueueSpeech(pc.text, cfg.bubbleDurationSec, "local");
                        }
                        break;
                    }
                }
            }

            for (auto& b : g_bursts) {
                if (b.handled) continue;
                if (trackTime > b.startTime - 0.25f) {
                    b.handled = true;
                    continue;
                }
                if (trackTime >= b.startTime - cfg.lookaheadSec) {
                    b.handled = true;
                    if (cfg.localGameplayCues && unscaledTime - g_lastWarningTime >= cfg.warningCooldownSec) {
                        g_lastWarningTime = unscaledTime;
                        SpeakCategory("upcoming_burst", tv, 2.5f);
                    }
                    break;
                }
            }

            for (auto& s : g_straights) {
                if (s.handled) continue;
                if (trackTime > s.endTime - 3.0f) {
                    s.handled = true;
                    continue;
                }
                if (trackTime >= s.startTime - 0.4f) {
                    s.handled = true;
                    if (cfg.localGameplayCues && unscaledTime - g_lastWarningTime >= cfg.warningCooldownSec) {
                        g_lastWarningTime = unscaledTime;
                        SpeakCategory("long_straight", tv, 2.8f);
                    }
                    break;
                }
            }

            // Reset diamond proximity tracking if head teleported (checkpoint respawn / warp)
            float headMoved = 0.0f;
            if (fs.hasHeadWorldPos) {
                if (g_prevHeadValid) {
                    float hdx = fs.headWorldPos.x - g_prevHeadWorld.x;
                    float hdy = fs.headWorldPos.y - g_prevHeadWorld.y;
                    float hdz = fs.headWorldPos.z - g_prevHeadWorld.z;
                    headMoved = std::sqrt(hdx * hdx + hdy * hdy + hdz * hdz);
                    if (headMoved > 12.0f) {
                        for (auto& dw : g_diamonds) {
                            if (!dw.handled) {
                                dw.wasNear = false;
                                dw.minDist = 1e9f;
                                dw.recedeTime = 0.0f;
                            }
                        }
                        g_revivedHoldoffUntil = std::max(g_revivedHoldoffUntil, unscaledTime + 0.35f);
                    }
                }
                g_prevHeadWorld = fs.headWorldPos;
                g_prevHeadValid = true;
            } else {
                g_prevHeadValid = false;
            }

            if (fs.hasHeadWorldPos && !g_diamonds.empty() && unscaledTime >= g_revivedHoldoffUntil && headMoved > 0.02f) {
                for (auto& dw : g_diamonds) {
                    if (dw.handled || !IsUnityObjectAlive(dw.obj)) continue;

                    bool enabled = true;
                    if (fDiamEnabled && (!g_diamontCls || Api().object_get_class(dw.obj) == g_diamontCls)) {
                        Api().field_get_value(dw.obj, fDiamEnabled, &enabled);
                    }
                    if (!enabled) continue;

                    if (mCompGetGo && mGoActiveInHier) {
                        Il2CppObject* dGo = InvokeSafe(mCompGetGo, dw.obj, nullptr);
                        if (!IsUnityObjectAlive(dGo) || !GetBoolProp(mGoActiveInHier, dGo, false)) continue;
                    }

                    bool isCol = false;
                    if (mDbIsCollected) {
                        const MethodInfo* vm = Api().object_get_virtual_method ? Api().object_get_virtual_method(dw.obj, mDbIsCollected) : mDbIsCollected;
                        isCol = GetBoolProp(vm ? vm : mDbIsCollected, dw.obj, false);
                    }
                    if (isCol) {
                        dw.handled = true;
                        continue;
                    }

                    bool missed = false;
                    float curDist = 1e9f;
                    Vector3 dp{ 0.f, 0.f, 0.f };
                    if (mCompGetTr && mTrGetPos) {
                        Il2CppObject* dTr = InvokeSafe(mCompGetTr, dw.obj, nullptr);
                        if (IsUnityObjectAlive(dTr)) {
                            if (Il2CppObject* dPosObj = InvokeSafe(mTrGetPos, dTr, nullptr)) {
                                dp = *reinterpret_cast<Vector3*>(Api().object_unbox(dPosObj));
                                if (std::fabs(dp.x) + std::fabs(dp.y) + std::fabs(dp.z) > 0.01f) {
                                    float dx = fs.headWorldPos.x - dp.x;
                                    float dy = fs.headWorldPos.y - dp.y;
                                    float dz = fs.headWorldPos.z - dp.z;
                                    curDist = std::sqrt(dx * dx + dy * dy + dz * dz);
                                    if (curDist < 11.0f) {
                                        dw.wasNear = true;
                                        if (curDist < dw.minDist) dw.minDist = curDist;
                                        dw.recedeTime = 0.0f;
                                    } else if (dw.wasNear) {
                                        if (curDist < dw.minDist) {
                                            dw.minDist = curDist;
                                            dw.recedeTime = 0.0f;
                                        } else if (curDist > dw.minDist + 3.0f && curDist > 5.5f) {
                                            dw.recedeTime += std::clamp(unscaledDt, 0.001f, 0.05f);
                                            if (dw.recedeTime >= 0.10f) missed = true;
                                        } else {
                                            dw.recedeTime = 0.0f;
                                        }
                                    }
                                }
                            }
                        }
                    }

                    if (missed) {
                        dw.handled = true;
                        Log("gameplay_tracker: diamond[%d] spatial miss minDist=%.1f curDist=%.1f dp=(%.1f,%.1f,%.1f) head=(%.1f,%.1f,%.1f)",
                            dw.index, dw.minDist, curDist, dp.x, dp.y, dp.z,
                            fs.headWorldPos.x, fs.headWorldPos.y, fs.headWorldPos.z);
                        SetEventMood(CompanionMood::Sad, 2.8f);
                        char fbuf[512];
                        snprintf(fbuf, sizeof(fbuf),
                            "\"level\":\"%s\",\"percent\":%d,\"time\":%.2f,\"diamond_idx\":%d,\"diamonds\":%d,\"min_dist\":%.2f",
                            JsonEscape(g_lvlKey).c_str(), pct, trackTime, dw.index, diamonds,
                            dw.minDist < 1000.0f ? dw.minDist : -1.0f);
                        std::string missPayload = std::string(fbuf) + ",\"drift\":" + BuildDriftJsonFragment(false);
                        EmitKeyEvent("diamond.missed", missPayload);
                        if (GetConfig().localGameplayCues && unscaledTime - g_lastDiamondMsgTime >= 0.8f) {
                            g_lastDiamondMsgTime = unscaledTime;
                            SpeakCategory("diamond_missed", tv, 2.8f);
                        }
                    }
                }
            }
        }
    } else {
        g_hookStartLvl = nullptr;
        g_hookCompleteLvl = nullptr;
        g_hookCrashLvl = nullptr;
        g_hookCrashHero = nullptr;
        g_hookDiamondLvl = nullptr;
        g_hookCrownLvl = nullptr;
    }

    fs.baseMood = ComputeGameplayBaseMood(trackTime, unscaledTime);
    g_prevLvlTime = trackTime;
    g_prevPercent = pct;
    g_prevDiamonds = diamonds;
    g_prevCrowns = effectiveCrowns;

    if (unscaledTime - g_lastStatePublishUnscaled >= 0.25f) {
        g_lastStatePublishUnscaled = unscaledTime;
        PublishStateSnapshotNow(fs.inLevel, pct, trackTime, diamonds, effectiveCrowns);
    }

    UpdateCompanionUI(fs);
}

} // namespace dlcomp
