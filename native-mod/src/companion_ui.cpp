#include "companion_ui.h"
#include "bridge_io.h"

#include <windowsx.h>
#include <cmath>
#include <algorithm>
#include <array>

namespace dlcomp {

namespace {

struct ExprSpriteSlot {
    CompanionMood mood = CompanionMood::Normal;
    const char* name = "normal";
    const char* relFile = "normal.png";
    Il2CppObject* sprite = nullptr;
    Il2CppObject* texture = nullptr;
    uint32_t sprGcHandle = 0;
    uint32_t texGcHandle = 0;
    Il2CppObject* preloadImg = nullptr;
    int texW = 1056;
    int texH = 1568;
    uint64_t fileWriteTime = 0;
    bool loadedOwn = false;
};

constexpr size_t kMoodCount = 6;
std::array<ExprSpriteSlot, kMoodCount> g_slots = {{
    { CompanionMood::Normal,    "normal",    "normal.png",    nullptr, nullptr, 0, 0, nullptr, 1056, 1568, 0, false },
    { CompanionMood::Focus,     "focus",     "focus.png",     nullptr, nullptr, 0, 0, nullptr, 1056, 1568, 0, false },
    { CompanionMood::Happy,     "happy",     "happy.png",     nullptr, nullptr, 0, 0, nullptr, 1056, 1568, 0, false },
    { CompanionMood::Celebrate, "celebrate", "celebrate.png", nullptr, nullptr, 0, 0, nullptr, 1056, 1568, 0, false },
    { CompanionMood::Sad,       "sad",       "sad.png",       nullptr, nullptr, 0, 0, nullptr, 1056, 1568, 0, false },
    { CompanionMood::Shock,     "shock",     "shock.png",     nullptr, nullptr, 0, 0, nullptr, 1056, 1568, 0, false }
}};

ExprSpriteSlot g_defaultCompanionSlot; // dl_companion/companion.png

bool g_uiAttempted = false;
bool g_uiReady = false;
bool g_userVisible = true;
bool g_bubbleVisible = false;

Il2CppObject* g_canvasGo = nullptr;
Il2CppObject* g_rootGo = nullptr;
Il2CppObject* g_rootRect = nullptr;
Il2CppObject* g_avatarGo = nullptr;
Il2CppObject* g_avatarImg = nullptr;
Il2CppObject* g_avatarRect = nullptr;
Il2CppObject* g_avatarTr = nullptr;
Il2CppObject* g_bubbleGo = nullptr;
Il2CppObject* g_bubbleRect = nullptr;
Il2CppObject* g_bubbleText = nullptr;

// Cached Unity reflection handles
Il2CppClass* g_goCls = nullptr;
Il2CppClass* g_camCls = nullptr;
Il2CppClass* g_screenCls = nullptr;
Il2CppClass* g_rectCls = nullptr;
Il2CppClass* g_trCls = nullptr;
Il2CppClass* g_textCls = nullptr;

const MethodInfo* mObjSetHideFlags = nullptr;
const MethodInfo* mGoSetActive = nullptr;
const MethodInfo* mCamMain = nullptr;
const MethodInfo* mCamW2S = nullptr;
const MethodInfo* mScrW = nullptr;
const MethodInfo* mScrH = nullptr;
const MethodInfo* mRectSetPos = nullptr;
const MethodInfo* mRectSetSize = nullptr;
const MethodInfo* mTrSetEuler = nullptr;
const MethodInfo* mTrSetScale = nullptr;
const MethodInfo* mImgSetSpr = nullptr;
const MethodInfo* mImgSetColor = nullptr;
const MethodInfo* mTextSetText = nullptr;
const MethodInfo* mTextSetFontSize = nullptr;
const MethodInfo* mTextPrefW = nullptr;
const MethodInfo* mTextPrefH = nullptr;
const MethodInfo* mCanvasForceUpdate = nullptr;

// Position & beat/micro-animation state
bool g_posInitialized = false;
float g_curX = 0.0f;
float g_curY = 0.0f;
float g_velX = 0.0f;
float g_velY = 0.0f;
float g_curAvW = 148.0f;
float g_curAvH = 220.0f;
int g_uiSw = 1920;
int g_uiSh = 1080;
bool g_isPlayingLive = false;
bool g_isAutopilotLive = false;
bool g_inLevelLive = false;

bool g_hasPrevHead = false;
Vector2 g_prevHeadScr{ 0.f, 0.f };
Vector2 g_smoothDirScr{ 0.707f, 0.707f };
Vector2 g_avgDirScr{ 0.0f, 1.0f };

// Autopilot dynamic FX (3D camera perspective + scene tint/blackout)
float g_facingScaleX = 1.0f;
float g_targetFacingX = 1.0f;
float g_smoothPitchX = 0.0f;
float g_smoothYawY = 0.0f;
float g_smoothRollZ = 0.0f;
bool g_hasPrevCamAngles = false;
float g_prevCamYawDeg = 0.0f;
float g_smoothCamYawVel = 0.0f;
Color g_curAvatarTint{ 1.f, 1.f, 1.f, 1.f };

float WrapAngleDeg180(float deg) {
    while (deg > 180.0f) deg -= 360.0f;
    while (deg < -180.0f) deg += 360.0f;
    return deg;
}

float g_beatTimer = 0.0f;
constexpr float kBeatDuration = 0.24f;
float g_beatSign = 1.0f;
float g_crashShakeTimer = 0.0f;
float g_bubbleExpireTime = 0.0f;
float g_curUnscaledTime = 0.0f;

// Active mood & hot-reload polling
CompanionMood g_eventMood = CompanionMood::Normal;
float g_eventMoodExpire = -1.0f;
int g_previewMoodIdx = -1; // -1 = automatic
float g_previewExpire = -1.0f;
int g_activeAppliedSlot = -1;
Il2CppObject* g_activeAppliedSprite = nullptr;
ULONGLONG g_lastExprPollMs = 0;

// Interactive drag-to-move & wheel-to-scale state
HWND g_gameHwnd = nullptr;
WNDPROC g_origWndProc = nullptr;
bool g_wndIsUnicode = false;
bool g_layoutInited = false;
float g_liveIdleXNorm = 0.905f;
float g_liveIdleYNorm = 0.24f;
float g_liveAvatarHeightPx = 220.0f;
float g_syncedCfgX = 0.905f;
float g_syncedCfgY = 0.24f;
float g_syncedCfgH = 220.0f;
bool g_isDragging = false;
int g_dragButton = 0; // 1 = left, 2 = right
float g_dragGrabOffX = 0.0f;
float g_dragGrabOffY = 0.0f;
bool g_layoutDirty = false;
ULONGLONG g_layoutSaveDueMs = 0;
bool g_preStartInputLocked = false;
std::string g_preStartWaitingNotice;
ULONGLONG g_lastPreStartNoticeMs = 0;

Il2CppObject* InvokeSafe(const MethodInfo* m, Il2CppObject* inst, void** args) {
    if (!m || !Api().runtime_invoke) return nullptr;
    Il2CppException* exc = nullptr;
    return Api().runtime_invoke(m, inst, args, &exc);
}

void GetScreenSize(int& outW, int& outH) {
    outW = 1920;
    outH = 1080;
    if (mScrW) {
        if (Il2CppObject* r = InvokeSafe(mScrW, nullptr, nullptr)) {
            int w = *reinterpret_cast<int*>(Api().object_unbox(r));
            if (w > 0) outW = w;
        }
    }
    if (mScrH) {
        if (Il2CppObject* r = InvokeSafe(mScrH, nullptr, nullptr)) {
            int h = *reinterpret_cast<int*>(Api().object_unbox(r));
            if (h > 0) outH = h;
        }
    }
}

void ReleaseSlotHandles(ExprSpriteSlot& s) {
    if (Api().gchandle_free) {
        if (s.sprGcHandle) { Api().gchandle_free(s.sprGcHandle); s.sprGcHandle = 0; }
        if (s.texGcHandle) { Api().gchandle_free(s.texGcHandle); s.texGcHandle = 0; }
    }
    s.sprite = nullptr;
    s.texture = nullptr;
    s.fileWriteTime = 0;
    s.loadedOwn = false;
}

void SyncPreloadImage(ExprSpriteSlot& s) {
    if (s.preloadImg && mImgSetSpr && s.sprite) {
        void* a[1] = { s.sprite };
        InvokeSafe(mImgSetSpr, s.preloadImg, a);
    }
}

bool LoadSpriteFromDisk(const std::string& path, ExprSpriteSlot& slot, bool logMipInfo) {
    const Il2CppImage* core = FindAssemblyImage("UnityEngine.CoreModule.dll");
    const Il2CppImage* imgMod = FindAssemblyImage("UnityEngine.ImageConversionModule.dll");
    const Il2CppImage* corlib = Api().get_corlib ? Api().get_corlib() : nullptr;
    if (!core || !imgMod || !corlib) return false;

    std::vector<uint8_t> pngBytes;
    if (!ReadFileBytes(path, pngBytes)) return false;

    Il2CppClass* byteCls = Api().class_from_name(corlib, "System", "Byte");
    Il2CppClass* texCls = Api().class_from_name(core, "UnityEngine", "Texture2D");
    Il2CppClass* imgConvCls = Api().class_from_name(imgMod, "UnityEngine", "ImageConversion");
    Il2CppClass* sprCls = Api().class_from_name(core, "UnityEngine", "Sprite");
    if (!byteCls || !texCls || !imgConvCls || !sprCls) return false;

    Il2CppArray* ilBytes = Api().array_new(byteCls, pngBytes.size());
    memcpy(reinterpret_cast<uint8_t*>(ilBytes) + 0x20, pngBytes.data(), pngBytes.size());

    // IMPORTANT: mipChain = true gives smooth anti-aliased Trilinear downscaling from 1056x1568!
    Il2CppObject* tex = Api().object_new(texCls);
    const MethodInfo* texCtor4 = FindMethodExact(texCls, ".ctor", { "System.Int32", "System.Int32", "UnityEngine.TextureFormat", "System.Boolean" });
    int tw = 2, th = 2;
    if (texCtor4) {
        int rgba32 = 4; // TextureFormat.RGBA32
        bool mipChain = true;
        void* texArgs4[4] = { &tw, &th, &rgba32, &mipChain };
        InvokeSafe(texCtor4, tex, texArgs4);
    } else {
        const MethodInfo* texCtor = FindMethodExact(texCls, ".ctor", { "System.Int32", "System.Int32" });
        void* texArgs[2] = { &tw, &th };
        InvokeSafe(texCtor, tex, texArgs);
    }

    const MethodInfo* mLoad3 = FindMethodExact(imgConvCls, "LoadImage", { "UnityEngine.Texture2D", "System.Byte[]", "System.Boolean" });
    Il2CppObject* loadRes = nullptr;
    if (mLoad3) {
        bool markNonReadable = false;
        void* loadArgs3[3] = { tex, ilBytes, &markNonReadable };
        loadRes = InvokeSafe(mLoad3, nullptr, loadArgs3);
    } else {
        const MethodInfo* mLoad = FindMethodExact(imgConvCls, "LoadImage", { "UnityEngine.Texture2D", "System.Byte[]" });
        void* loadArgs[2] = { tex, ilBytes };
        loadRes = InvokeSafe(mLoad, nullptr, loadArgs);
    }
    bool ok = (loadRes && Api().object_unbox) ? *reinterpret_cast<bool*>(Api().object_unbox(loadRes)) : false;
    if (!ok) return false;

    // Clamp wrapMode prevents right/bottom border bleed; Trilinear filter uses mipmaps cleanly
    if (const MethodInfo* mSetWrap = FindMethodUp(texCls, "set_wrapMode", 1)) {
        int clampMode = 1; // TextureWrapMode.Clamp
        void* wArgs[1] = { &clampMode };
        InvokeSafe(mSetWrap, tex, wArgs);
    }
    if (const MethodInfo* mSetFilter = FindMethodUp(texCls, "set_filterMode", 1)) {
        int trilinearMode = 2; // FilterMode.Trilinear
        void* fArgs[1] = { &trilinearMode };
        InvokeSafe(mSetFilter, tex, fArgs);
    }
    if (const MethodInfo* mSetAniso = FindMethodUp(texCls, "set_anisoLevel", 1)) {
        int aniso = 4;
        void* aArgs[1] = { &aniso };
        InvokeSafe(mSetAniso, tex, aArgs);
    }

    int mipCount = 1;
    if (const MethodInfo* mMipCnt = FindMethodUp(texCls, "get_mipmapCount", 0)) {
        if (Il2CppObject* mo = InvokeSafe(mMipCnt, tex, nullptr)) {
            mipCount = *reinterpret_cast<int*>(Api().object_unbox(mo));
        }
    }

    const MethodInfo* mW = FindMethodUp(texCls, "get_width", 0);
    const MethodInfo* mH = FindMethodUp(texCls, "get_height", 0);
    int w = 1056, h = 1568;
    if (Il2CppObject* wObj = InvokeSafe(mW, tex, nullptr)) w = *reinterpret_cast<int*>(Api().object_unbox(wObj));
    if (Il2CppObject* hObj = InvokeSafe(mH, tex, nullptr)) h = *reinterpret_cast<int*>(Api().object_unbox(hObj));

    const MethodInfo* mCreate = FindMethodExact(sprCls, "Create", { "UnityEngine.Texture2D", "UnityEngine.Rect", "UnityEngine.Vector2" });
    Rect rect{ 0.f, 0.f, static_cast<float>(w), static_cast<float>(h) };
    Vector2 pivot{ 0.5f, 0.5f };
    void* sprArgs[3] = { tex, &rect, &pivot };
    Il2CppObject* spr = InvokeSafe(mCreate, nullptr, sprArgs);
    if (!spr) return false;

    // HideFlags.HideAndDontSave (61) includes DontUnloadUnusedAsset (32)
    if (mObjSetHideFlags) {
        int hideAndDontSave = 61;
        void* hfArgs[1] = { &hideAndDontSave };
        InvokeSafe(mObjSetHideFlags, tex, hfArgs);
        InvokeSafe(mObjSetHideFlags, spr, hfArgs);
    }

    ReleaseSlotHandles(slot);
    if (Api().gchandle_new) {
        slot.texGcHandle = Api().gchandle_new(tex, false);
        slot.sprGcHandle = Api().gchandle_new(spr, false);
    }
    slot.texture = tex;
    slot.sprite = spr;
    slot.texW = w;
    slot.texH = h;
    SyncPreloadImage(slot);
    if (logMipInfo) {
        Log("companion_ui: tex setup size=%dx%d mipmaps=%d wrap=Clamp filter=Trilinear", w, h, mipCount);
    }
    return true;
}

void ReleaseAllSprites() {
    ReleaseSlotHandles(g_defaultCompanionSlot);
    for (auto& s : g_slots) {
        ReleaseSlotHandles(s);
    }
    g_activeAppliedSprite = nullptr;
    g_activeAppliedSlot = -1;
}

void LoadOrRefreshSprites(bool initialLoad) {
    const CompanionConfig& cfg = GetConfig();
    std::string defPath = ResolveCompanionAssetPath(cfg.spriteRelPath);
    uint64_t defWt = 0;
    if (!GetFileWriteTime64(defPath, defWt)) {
        std::string legacyDef = ResolveCompanionAssetPath("dl_companion\\companion.png");
        if (GetFileWriteTime64(legacyDef, defWt)) {
            defPath = legacyDef;
        }
    }
    if (defWt != 0 && (defWt != g_defaultCompanionSlot.fileWriteTime || !g_defaultCompanionSlot.sprite)) {
        if (LoadSpriteFromDisk(defPath, g_defaultCompanionSlot, initialLoad)) {
            g_defaultCompanionSlot.fileWriteTime = defWt;
            g_defaultCompanionSlot.loadedOwn = true;
            Log("companion_ui: loaded default sprite %s (%dx%d)",
                defPath.c_str(), g_defaultCompanionSlot.texW, g_defaultCompanionSlot.texH);
            if (!initialLoad) g_activeAppliedSprite = nullptr;
        }
    }

    std::string exprDir = ResolveCompanionAssetPath(cfg.expressionsRelDir);
    std::string legacyExprDir = ResolveCompanionAssetPath("dl_companion\\expressions");
    for (auto& s : g_slots) {
        std::string p = exprDir + "\\" + s.relFile;
        uint64_t wt = 0;
        if (!GetFileWriteTime64(p, wt) && legacyExprDir != exprDir) {
            std::string lp = legacyExprDir + "\\" + s.relFile;
            if (GetFileWriteTime64(lp, wt)) {
                p = lp;
            }
        }
        if (wt != 0) {
            if (wt != s.fileWriteTime || !s.sprite) {
                if (LoadSpriteFromDisk(p, s, false)) {
                    s.fileWriteTime = wt;
                    s.loadedOwn = true;
                    Log("companion_ui: loaded expression '%s' (%dx%d) from %s", s.name, s.texW, s.texH, p.c_str());
                    if (!initialLoad) g_activeAppliedSprite = nullptr;
                }
            }
        } else if (s.loadedOwn) {
            ReleaseSlotHandles(s);
            if (!initialLoad) g_activeAppliedSprite = nullptr;
        }
    }
}

const ExprSpriteSlot& ResolveSlotWithFallback(CompanionMood mood, bool& outUsedFallback) {
    int idx = static_cast<int>(mood);
    if (idx >= 0 && idx < static_cast<int>(kMoodCount) && g_slots[idx].loadedOwn && g_slots[idx].sprite) {
        outUsedFallback = false;
        return g_slots[idx];
    }
    outUsedFallback = true;
    if (mood == CompanionMood::Focus && g_slots[static_cast<int>(CompanionMood::Happy)].loadedOwn) {
        return g_slots[static_cast<int>(CompanionMood::Happy)];
    }
    if (mood == CompanionMood::Celebrate && g_slots[static_cast<int>(CompanionMood::Happy)].loadedOwn) {
        return g_slots[static_cast<int>(CompanionMood::Happy)];
    }
    if (mood == CompanionMood::Shock && g_slots[static_cast<int>(CompanionMood::Sad)].loadedOwn) {
        return g_slots[static_cast<int>(CompanionMood::Sad)];
    }
    if (g_slots[static_cast<int>(CompanionMood::Normal)].loadedOwn) {
        return g_slots[static_cast<int>(CompanionMood::Normal)];
    }
    return g_defaultCompanionSlot;
}

Il2CppObject* CreateFontObject(int fontSize) {
    const Il2CppImage* textMod = FindAssemblyImage("UnityEngine.TextRenderingModule.dll");
    if (!textMod) return nullptr;
    Il2CppClass* fontCls = Api().class_from_name(textMod, "UnityEngine", "Font");
    if (!fontCls) return nullptr;

    const MethodInfo* mCreateDyn = FindMethodExact(fontCls, "CreateDynamicFontFromOSFont", { "System.String", "System.Int32" });
    const char* candidates[] = { "Microsoft YaHei", "Microsoft YaHei UI", "SimHei", "Arial" };
    if (mCreateDyn) {
        for (const char* nm : candidates) {
            Il2CppString* fn = Utf8ToIl2CppStr(nm);
            void* args[2] = { fn, &fontSize };
            Il2CppObject* f = InvokeSafe(mCreateDyn, nullptr, args);
            if (f) {
                Log("companion_ui: created dynamic font '%s' size=%d -> %p", nm, fontSize, f);
                return f;
            }
        }
    }
    const MethodInfo* mDef = FindMethodUp(fontCls, "GetDefault", 0);
    return InvokeSafe(mDef, nullptr, nullptr);
}

// --- Win32 Drag & MouseWheel Hook ---
void ClientToUnityCoords(HWND hwnd, int cx, int cy, float& outUx, float& outUy) {
    RECT rc{};
    GetClientRect(hwnd, &rc);
    int cw = std::max<int>(1, rc.right - rc.left);
    int ch = std::max<int>(1, rc.bottom - rc.top);
    outUx = static_cast<float>(cx) * (static_cast<float>(g_uiSw) / static_cast<float>(cw));
    outUy = static_cast<float>(ch - cy) * (static_cast<float>(g_uiSh) / static_cast<float>(ch));
}

bool HitTestAvatar(float ux, float uy) {
    if (!g_uiReady || !g_userVisible || !GetConfig().enabled) return false;
    float hw = std::max(36.0f, g_curAvW * 0.44f);
    float hh = std::max(48.0f, g_curAvH * 0.47f);
    return (std::fabs(ux - g_curX) <= hw) && (std::fabs(uy - g_curY) <= hh);
}

LRESULT CALLBACK CompanionWndProc(HWND hwnd, UINT uMsg, WPARAM wParam, LPARAM lParam) {
    if (g_preStartInputLocked && g_isAutopilotLive && g_inLevelLive && !g_isPlayingLive) {
        auto notifyWait = [&]() {
            ULONGLONG now = GetTickCount64();
            if (now - g_lastPreStartNoticeMs >= 1600) {
                g_lastPreStartNoticeMs = now;
                std::string tip = g_preStartWaitingNotice.empty()
                    ? Loc(u8"伴侣正在编写通关秘籍，写好前暂不可开跑哦（ESC 可退回）～",
                          "Preparing Playbook before launch (press ESC to exit)~")
                    : g_preStartWaitingNotice;
                QueueSpeech(tip, 2.4f, "local", "focus");
            }
        };
        if (uMsg == WM_KEYDOWN && (wParam == VK_SPACE || wParam == VK_RETURN || wParam == VK_UP)) {
            if ((lParam & (1LL << 30)) == 0) notifyWait();
            return 0;
        }
        if (uMsg == WM_LBUTTONDOWN || uMsg == WM_LBUTTONDBLCLK) {
            int cx = GET_X_LPARAM(lParam);
            int cy = GET_Y_LPARAM(lParam);
            RECT rc{};
            GetClientRect(hwnd, &rc);
            int cw = std::max(1L, rc.right - rc.left);
            int ch = std::max(1L, rc.bottom - rc.top);
            float ux = 0.0f, uy = 0.0f;
            ClientToUnityCoords(hwnd, cx, cy, ux, uy);
            bool inExitCorner = (cx <= cw * 0.16f && (cy <= ch * 0.18f || cy >= ch * 0.78f));
            bool onAvatar = HitTestAvatar(ux, uy);
            if (!inExitCorner && !onAvatar) {
                if (uMsg == WM_LBUTTONDOWN) notifyWait();
                return 0;
            }
        }
    }

    if (g_uiReady && g_userVisible && GetConfig().enabled && !(g_isAutopilotLive && g_isPlayingLive)) {
        switch (uMsg) {
            case WM_LBUTTONDOWN:
            case WM_RBUTTONDOWN: {
                int cx = GET_X_LPARAM(lParam);
                int cy = GET_Y_LPARAM(lParam);
                float ux = 0.0f, uy = 0.0f;
                ClientToUnityCoords(hwnd, cx, cy, ux, uy);
                bool modKey = ((GetKeyState(VK_MENU) & 0x8000) != 0) || ((GetKeyState(VK_CONTROL) & 0x8000) != 0);
                bool allowBtn = (uMsg == WM_RBUTTONDOWN) || (!g_isPlayingLive || modKey);
                if (allowBtn && HitTestAvatar(ux, uy)) {
                    g_isDragging = true;
                    g_dragButton = (uMsg == WM_RBUTTONDOWN) ? 2 : 1;
                    g_dragGrabOffX = ux - g_curX;
                    g_dragGrabOffY = uy - g_curY;
                    SetCapture(hwnd);
                    return 0;
                }
                break;
            }
            case WM_MOUSEMOVE: {
                if (g_isDragging) {
                    int cx = GET_X_LPARAM(lParam);
                    int cy = GET_Y_LPARAM(lParam);
                    float ux = 0.0f, uy = 0.0f;
                    ClientToUnityCoords(hwnd, cx, cy, ux, uy);
                    float nx = std::clamp((ux - g_dragGrabOffX) / std::max(1, g_uiSw), 0.04f, 0.96f);
                    float ny = std::clamp((uy - g_dragGrabOffY) / std::max(1, g_uiSh), 0.04f, 0.96f);
                    g_liveIdleXNorm = nx;
                    g_liveIdleYNorm = ny;
                    g_curX = nx * g_uiSw;
                    g_curY = ny * g_uiSh;
                    g_layoutDirty = true;
                    return 0;
                }
                break;
            }
            case WM_LBUTTONUP:
            case WM_RBUTTONUP: {
                if (g_isDragging) {
                    bool match = (g_dragButton == 1 && uMsg == WM_LBUTTONUP) || (g_dragButton == 2 && uMsg == WM_RBUTTONUP);
                    if (match) {
                        g_isDragging = false;
                        g_dragButton = 0;
                        ReleaseCapture();
                        UpdateAndSaveLayoutConfig(g_liveIdleXNorm, g_liveIdleYNorm, g_liveAvatarHeightPx);
                        g_syncedCfgX = g_liveIdleXNorm;
                        g_syncedCfgY = g_liveIdleYNorm;
                        g_syncedCfgH = g_liveAvatarHeightPx;
                        g_layoutDirty = false;
                        return 0;
                    }
                }
                break;
            }
            case WM_CAPTURECHANGED: {
                if (g_isDragging) {
                    g_isDragging = false;
                    g_dragButton = 0;
                    g_layoutSaveDueMs = GetTickCount64() + 200;
                }
                break;
            }
            case WM_MOUSEWHEEL: {
                POINT pt{ GET_X_LPARAM(lParam), GET_Y_LPARAM(lParam) };
                ScreenToClient(hwnd, &pt);
                float ux = 0.0f, uy = 0.0f;
                ClientToUnityCoords(hwnd, pt.x, pt.y, ux, uy);
                if (HitTestAvatar(ux, uy)) {
                    int delta = GET_WHEEL_DELTA_WPARAM(wParam);
                    float step = (static_cast<float>(delta) / 120.0f) * 14.0f;
                    g_liveAvatarHeightPx = std::clamp(g_liveAvatarHeightPx + step, 90.0f, 520.0f);
                    g_layoutDirty = true;
                    g_layoutSaveDueMs = GetTickCount64() + 550;
                    return 0;
                }
                break;
            }
            default: break;
        }
    }
    if (g_origWndProc) {
        return g_wndIsUnicode
            ? CallWindowProcW(g_origWndProc, hwnd, uMsg, wParam, lParam)
            : CallWindowProcA(g_origWndProc, hwnd, uMsg, wParam, lParam);
    }
    return DefWindowProcW(hwnd, uMsg, wParam, lParam);
}

BOOL CALLBACK FindUnityHwndEnum(HWND hwnd, LPARAM lParam) {
    DWORD pid = 0;
    GetWindowThreadProcessId(hwnd, &pid);
    if (pid == GetCurrentProcessId() && IsWindowVisible(hwnd)) {
        RECT rc{};
        GetClientRect(hwnd, &rc);
        if (rc.right - rc.left > 200 && rc.bottom - rc.top > 200) {
            *reinterpret_cast<HWND*>(lParam) = hwnd;
            return FALSE;
        }
    }
    return TRUE;
}

void EnsureWndProcHooked() {
    if (g_gameHwnd && IsWindow(g_gameHwnd)) return;
    HWND target = GetActiveWindow();
    DWORD pid = 0;
    if (target) GetWindowThreadProcessId(target, &pid);
    if (!target || pid != GetCurrentProcessId()) {
        target = nullptr;
        EnumWindows(FindUnityHwndEnum, reinterpret_cast<LPARAM>(&target));
    }
    if (!target) return;
    g_wndIsUnicode = (IsWindowUnicode(target) != FALSE);
    LONG_PTR prev = g_wndIsUnicode
        ? SetWindowLongPtrW(target, GWLP_WNDPROC, reinterpret_cast<LONG_PTR>(CompanionWndProc))
        : SetWindowLongPtrA(target, GWLP_WNDPROC, reinterpret_cast<LONG_PTR>(CompanionWndProc));
    if (prev) {
        g_origWndProc = reinterpret_cast<WNDPROC>(prev);
        g_gameHwnd = target;
        Log("companion_ui: subclassed WndProc on HWND %p (unicode=%d)", target, g_wndIsUnicode ? 1 : 0);
    }
}

void UnhookWndProc() {
    if (g_gameHwnd && g_origWndProc && IsWindow(g_gameHwnd)) {
        if (g_wndIsUnicode) SetWindowLongPtrW(g_gameHwnd, GWLP_WNDPROC, reinterpret_cast<LONG_PTR>(g_origWndProc));
        else SetWindowLongPtrA(g_gameHwnd, GWLP_WNDPROC, reinterpret_cast<LONG_PTR>(g_origWndProc));
    }
    g_gameHwnd = nullptr;
    g_origWndProc = nullptr;
    g_isDragging = false;
}

bool BuildUiObjects() {
    const Il2CppImage* core = FindAssemblyImage("UnityEngine.CoreModule.dll");
    const Il2CppImage* uiCore = FindAssemblyImage("UnityEngine.UIModule.dll");
    const Il2CppImage* ui = FindAssemblyImage("UnityEngine.UI.dll");
    if (!core || !uiCore || !ui) {
        Log("companion_ui: Unity UI images not ready yet");
        return false;
    }

    g_goCls = Api().class_from_name(core, "UnityEngine", "GameObject");
    g_camCls = Api().class_from_name(core, "UnityEngine", "Camera");
    g_screenCls = Api().class_from_name(core, "UnityEngine", "Screen");
    g_rectCls = Api().class_from_name(core, "UnityEngine", "RectTransform");
    g_trCls = Api().class_from_name(core, "UnityEngine", "Transform");
    Il2CppClass* uObjCls = Api().class_from_name(core, "UnityEngine", "Object");
    Il2CppClass* canvasCls = Api().class_from_name(uiCore, "UnityEngine", "Canvas");
    Il2CppClass* scalerCls = Api().class_from_name(ui, "UnityEngine.UI", "CanvasScaler");
    Il2CppClass* imageCls = Api().class_from_name(ui, "UnityEngine.UI", "Image");
    g_textCls = Api().class_from_name(ui, "UnityEngine.UI", "Text");

    if (!g_goCls || !g_camCls || !g_rectCls || !g_trCls || !uObjCls || !canvasCls || !imageCls || !g_textCls) {
        Log("companion_ui: missing required Unity UI classes");
        return false;
    }

    // Cache methods
    mObjSetHideFlags = FindMethodUp(uObjCls, "set_hideFlags", 1);
    mGoSetActive = FindMethodUp(g_goCls, "SetActive", 1);
    mCamMain = FindMethodUp(g_camCls, "get_main", 0);
    mCamW2S = FindMethodExact(g_camCls, "WorldToScreenPoint", { "UnityEngine.Vector3" });
    mScrW = g_screenCls ? FindMethodUp(g_screenCls, "get_width", 0) : nullptr;
    mScrH = g_screenCls ? FindMethodUp(g_screenCls, "get_height", 0) : nullptr;
    mRectSetPos = FindMethodUp(g_rectCls, "set_anchoredPosition", 1);
    mRectSetSize = FindMethodUp(g_rectCls, "set_sizeDelta", 1);
    mTrSetEuler = FindMethodUp(g_trCls, "set_localEulerAngles", 1);
    mTrSetScale = FindMethodUp(g_trCls, "set_localScale", 1);
    mImgSetSpr = FindMethodUp(imageCls, "set_sprite", 1);
    mImgSetColor = FindMethodUp(imageCls, "set_color", 1);
    mTextSetText = FindMethodUp(g_textCls, "set_text", 1);
    mTextSetFontSize = FindMethodUp(g_textCls, "set_fontSize", 1);
    mTextPrefW = FindMethodUp(g_textCls, "get_preferredWidth", 0);
    mTextPrefH = FindMethodUp(g_textCls, "get_preferredHeight", 0);
    mCanvasForceUpdate = FindMethodUp(canvasCls, "ForceUpdateCanvases", 0);

    LoadOrRefreshSprites(true);
    bool unusedFb = false;
    const ExprSpriteSlot& initSlot = ResolveSlotWithFallback(CompanionMood::Normal, unusedFb);
    if (!initSlot.sprite) {
        Log("companion_ui: failed loading any companion sprite");
        return false;
    }

    const MethodInfo* goCtor1 = FindMethodExact(g_goCls, ".ctor", { "System.String" });
    const MethodInfo* mAddComp = FindMethodExact(g_goCls, "AddComponent", { "System.Type" });
    const MethodInfo* mGetTr = FindMethodUp(g_goCls, "get_transform", 0);
    const MethodInfo* mSetParent = FindMethodExact(g_trCls, "SetParent", { "UnityEngine.Transform", "System.Boolean" });
    const MethodInfo* mDontDestroy = FindMethodUp(uObjCls, "DontDestroyOnLoad", 1);

    const MethodInfo* mAMin = FindMethodUp(g_rectCls, "set_anchorMin", 1);
    const MethodInfo* mAMax = FindMethodUp(g_rectCls, "set_anchorMax", 1);
    const MethodInfo* mPiv = FindMethodUp(g_rectCls, "set_pivot", 1);
    const MethodInfo* mOffMin = FindMethodUp(g_rectCls, "set_offsetMin", 1);
    const MethodInfo* mOffMax = FindMethodUp(g_rectCls, "set_offsetMax", 1);

    const MethodInfo* mImgSetPreserve = FindMethodUp(imageCls, "set_preserveAspect", 1);
    const MethodInfo* mImgSetRaycast = FindMethodUp(imageCls, "set_raycastTarget", 1);
    const MethodInfo* mImgGetRect = FindMethodUp(imageCls, "get_rectTransform", 0);

    auto makeGo = [&](const char* name, Il2CppObject* parentTr) -> Il2CppObject* {
        Il2CppObject* go = Api().object_new(g_goCls);
        Il2CppString* sn = Utf8ToIl2CppStr(name);
        void* a[1] = { sn };
        InvokeSafe(goCtor1, go, a);
        if (parentTr) {
            Il2CppObject* tr = InvokeSafe(mGetTr, go, nullptr);
            bool stay = false;
            void* p[2] = { parentTr, &stay };
            InvokeSafe(mSetParent, tr, p);
        }
        return go;
    };
    auto addComp = [&](Il2CppObject* go, Il2CppClass* cls) -> Il2CppObject* {
        void* a[1] = { Api().type_get_object(Api().class_get_type(cls)) };
        return InvokeSafe(mAddComp, go, a);
    };
    auto setRectVec = [&](const MethodInfo* m, Il2CppObject* rt, Vector2 v) {
        if (!m || !rt) return;
        void* a[1] = { &v };
        InvokeSafe(m, rt, a);
    };

    // 1. Canvas (ConstantPixelSize scaleFactor=1)
    g_canvasGo = makeGo("DLCompanionCanvas", nullptr);
    void* ddArgs[1] = { g_canvasGo };
    InvokeSafe(mDontDestroy, nullptr, ddArgs);

    Il2CppObject* canvas = addComp(g_canvasGo, canvasCls);
    int renderMode = 0; // ScreenSpaceOverlay
    void* rmArgs[1] = { &renderMode };
    InvokeSafe(FindMethodUp(canvasCls, "set_renderMode", 1), canvas, rmArgs);
    int sortOrder = 32767;
    void* soArgs[1] = { &sortOrder };
    InvokeSafe(FindMethodUp(canvasCls, "set_sortingOrder", 1), canvas, soArgs);

    if (scalerCls) {
        Il2CppObject* scaler = addComp(g_canvasGo, scalerCls);
        int scaleMode = 0; // ConstantPixelSize
        void* smArgs[1] = { &scaleMode };
        InvokeSafe(FindMethodUp(scalerCls, "set_uiScaleMode", 1), scaler, smArgs);
        float sf = 1.0f;
        void* sfArgs[1] = { &sf };
        InvokeSafe(FindMethodUp(scalerCls, "set_scaleFactor", 1), scaler, sfArgs);
    }

    Il2CppObject* canvasTr = InvokeSafe(mGetTr, g_canvasGo, nullptr);

    // 1b. Invisible preload Image holders so Resources.UnloadUnusedAssets() NEVER unloads off-screen expressions!
    bool falsity = false, truth = true;
    void* fArg[1] = { &falsity };
    void* tArg[1] = { &truth };
    Il2CppObject* preloadRoot = makeGo("DLCompanionPreload", canvasTr);
    Il2CppObject* preloadTr = InvokeSafe(mGetTr, preloadRoot, nullptr);
    auto createPreloadHolder = [&](const char* nm, ExprSpriteSlot& slot) {
        Il2CppObject* pGo = makeGo(nm, preloadTr);
        Il2CppObject* pImg = addComp(pGo, imageCls);
        slot.preloadImg = pImg;
        Color invis{ 1.f, 1.f, 1.f, 0.f };
        void* cArg[1] = { &invis };
        InvokeSafe(mImgSetColor, pImg, cArg);
        InvokeSafe(mImgSetRaycast, pImg, fArg);
        Il2CppObject* pRect = InvokeSafe(mImgGetRect, pImg, nullptr);
        setRectVec(mRectSetSize, pRect, { 1.f, 1.f });
        setRectVec(mRectSetPos, pRect, { -2000.f, -2000.f });
        SyncPreloadImage(slot);
    };
    createPreloadHolder("DLPreload_default", g_defaultCompanionSlot);
    for (auto& s : g_slots) {
        std::string nm = std::string("DLPreload_") + s.name;
        createPreloadHolder(nm.c_str(), s);
    }

    // 2. Root container anchored at bottom-left (0,0) with pivot (0.5, 0.5)
    g_rootGo = makeGo("DLCompanionRoot", canvasTr);
    g_rootRect = addComp(g_rootGo, g_rectCls);
    setRectVec(mAMin, g_rootRect, { 0.f, 0.f });
    setRectVec(mAMax, g_rootRect, { 0.f, 0.f });
    setRectVec(mPiv, g_rootRect, { 0.5f, 0.5f });
    setRectVec(mRectSetSize, g_rootRect, { 10.f, 10.f });

    Il2CppObject* rootTr = InvokeSafe(mGetTr, g_rootGo, nullptr);

    // 3. Avatar image
    g_avatarGo = makeGo("DLCompanionAvatar", rootTr);
    g_avatarImg = addComp(g_avatarGo, imageCls);
    g_avatarTr = InvokeSafe(mGetTr, g_avatarGo, nullptr);
    g_avatarRect = InvokeSafe(mImgGetRect, g_avatarImg, nullptr);
    void* sprArgs[1] = { initSlot.sprite };
    InvokeSafe(mImgSetSpr, g_avatarImg, sprArgs);
    g_activeAppliedSprite = initSlot.sprite;
    g_activeAppliedSlot = 0;

    InvokeSafe(mImgSetPreserve, g_avatarImg, tArg);
    InvokeSafe(mImgSetRaycast, g_avatarImg, fArg);
    setRectVec(mAMin, g_avatarRect, { 0.5f, 0.5f });
    setRectVec(mAMax, g_avatarRect, { 0.5f, 0.5f });
    setRectVec(mPiv, g_avatarRect, { 0.5f, 0.5f });
    setRectVec(mRectSetPos, g_avatarRect, { 0.f, 0.f });

    // 4. Speech Bubble directly above avatar
    g_bubbleGo = makeGo("DLCompanionBubble", rootTr);
    Il2CppObject* bubbleBorderImg = addComp(g_bubbleGo, imageCls);
    g_bubbleRect = InvokeSafe(mImgGetRect, bubbleBorderImg, nullptr);
    Color borderCol{ 0.36f, 0.65f, 0.98f, 0.94f };
    void* bColArg[1] = { &borderCol };
    InvokeSafe(mImgSetColor, bubbleBorderImg, bColArg);
    InvokeSafe(mImgSetRaycast, bubbleBorderImg, fArg);
    setRectVec(mAMin, g_bubbleRect, { 0.5f, 0.5f });
    setRectVec(mAMax, g_bubbleRect, { 0.5f, 0.5f });
    setRectVec(mPiv, g_bubbleRect, { 0.5f, 0.0f });

    Il2CppObject* bubbleTr = InvokeSafe(mGetTr, g_bubbleGo, nullptr);

    Il2CppObject* bubbleBgGo = makeGo("DLCompanionBubbleBg", bubbleTr);
    Il2CppObject* bubbleBgImg = addComp(bubbleBgGo, imageCls);
    Il2CppObject* bubbleBgRect = InvokeSafe(mImgGetRect, bubbleBgImg, nullptr);
    Color bgCol{ 0.07f, 0.09f, 0.16f, 0.91f };
    void* bgColArg[1] = { &bgCol };
    InvokeSafe(mImgSetColor, bubbleBgImg, bgColArg);
    InvokeSafe(mImgSetRaycast, bubbleBgImg, fArg);
    setRectVec(mAMin, bubbleBgRect, { 0.f, 0.f });
    setRectVec(mAMax, bubbleBgRect, { 1.f, 1.f });
    setRectVec(mOffMin, bubbleBgRect, { 2.5f, 2.5f });
    setRectVec(mOffMax, bubbleBgRect, { -2.5f, -2.5f });

    Il2CppObject* bubbleTextGo = makeGo("DLCompanionBubbleText", bubbleTr);
    g_bubbleText = addComp(bubbleTextGo, g_textCls);
    Il2CppObject* txtRect = InvokeSafe(FindMethodUp(g_textCls, "get_rectTransform", 0), g_bubbleText, nullptr);
    setRectVec(mAMin, txtRect, { 0.f, 0.f });
    setRectVec(mAMax, txtRect, { 1.f, 1.f });
    setRectVec(mOffMin, txtRect, { 12.f, 7.f });
    setRectVec(mOffMax, txtRect, { -12.f, -7.f });

    if (Il2CppObject* fontObj = CreateFontObject(22)) {
        void* fArgs[1] = { fontObj };
        InvokeSafe(FindMethodUp(g_textCls, "set_font", 1), g_bubbleText, fArgs);
    }
    Color txtCol{ 0.96f, 0.98f, 1.0f, 1.0f };
    void* tcArg[1] = { &txtCol };
    InvokeSafe(FindMethodUp(g_textCls, "set_color", 1), g_bubbleText, tcArg);
    int fontSz = 18;
    void* fsArg[1] = { &fontSz };
    InvokeSafe(mTextSetFontSize, g_bubbleText, fsArg);
    int alignCenter = 4; // MiddleCenter
    void* alArg[1] = { &alignCenter };
    InvokeSafe(FindMethodUp(g_textCls, "set_alignment", 1), g_bubbleText, alArg);
    int wrapMode = 0; // HorizontalWrapMode.Wrap
    void* hwArg[1] = { &wrapMode };
    InvokeSafe(FindMethodUp(g_textCls, "set_horizontalOverflow", 1), g_bubbleText, hwArg);
    int vOverflow = 1; // VerticalWrapMode.Overflow
    void* vwArg[1] = { &vOverflow };
    InvokeSafe(FindMethodUp(g_textCls, "set_verticalOverflow", 1), g_bubbleText, vwArg);
    InvokeSafe(FindMethodUp(g_textCls, "set_supportRichText", 1), g_bubbleText, fArg);
    InvokeSafe(FindMethodUp(g_textCls, "set_raycastTarget", 1), g_bubbleText, fArg);

    InvokeSafe(mGoSetActive, g_bubbleGo, fArg);
    g_bubbleVisible = false;

    const CompanionConfig& cfg = GetConfig();
    if (!g_layoutInited) {
        g_liveIdleXNorm = cfg.idleXNorm;
        g_liveIdleYNorm = cfg.idleYNorm;
        g_liveAvatarHeightPx = cfg.avatarHeightPx;
        g_syncedCfgX = cfg.idleXNorm;
        g_syncedCfgY = cfg.idleYNorm;
        g_syncedCfgH = cfg.avatarHeightPx;
        g_layoutInited = true;
    }

    int sw = 1920, sh = 1080;
    GetScreenSize(sw, sh);
    g_uiSw = sw;
    g_uiSh = sh;
    g_curX = sw * g_liveIdleXNorm;
    g_curY = sh * g_liveIdleYNorm;
    g_posInitialized = true;
    g_uiReady = true;
    EnsureWndProcHooked();
    Log("companion_ui: initialized overlay canvas (%dx%d, mode=%s, height=%.0f)", sw, sh, cfg.displayMode.c_str(), g_liveAvatarHeightPx);
    return true;
}

void ApplyBubbleTextLayout(const std::string& utf8Text, float uiScale) {
    if (!g_bubbleText || !g_bubbleRect) return;
    int fSize = static_cast<int>(std::clamp(19.0f * uiScale, 13.0f, 34.0f));
    void* fsArg[1] = { &fSize };
    InvokeSafe(mTextSetFontSize, g_bubbleText, fsArg);

    float maxW = 290.0f * uiScale;
    float minW = 110.0f * uiScale;
    float padX = 28.0f * uiScale;
    float padY = 18.0f * uiScale;

    Vector2 preSize{ maxW - padX, 80.0f * uiScale };
    void* psArg[1] = { &preSize };
    InvokeSafe(mRectSetSize, g_bubbleRect, psArg);

    Il2CppString* str = Utf8ToIl2CppStr(utf8Text);
    void* sArg[1] = { str };
    InvokeSafe(mTextSetText, g_bubbleText, sArg);

    float prefW = maxW - padX;
    if (mTextPrefW) {
        if (Il2CppObject* r = InvokeSafe(mTextPrefW, g_bubbleText, nullptr)) {
            prefW = *reinterpret_cast<float*>(Api().object_unbox(r));
        }
    }
    float boxW = std::clamp(prefW + padX, minW, maxW);
    Vector2 widthSize{ boxW, 80.0f * uiScale };
    void* wsArg[1] = { &widthSize };
    InvokeSafe(mRectSetSize, g_bubbleRect, wsArg);
    InvokeSafe(mCanvasForceUpdate, nullptr, nullptr);

    float prefH = 26.0f * uiScale;
    if (mTextPrefH) {
        if (Il2CppObject* r = InvokeSafe(mTextPrefH, g_bubbleText, nullptr)) {
            prefH = *reinterpret_cast<float*>(Api().object_unbox(r));
        }
    }
    float boxH = std::max(40.0f * uiScale, prefH + padY);
    Vector2 finalSize{ boxW, boxH };
    void* fArg[1] = { &finalSize };
    InvokeSafe(mRectSetSize, g_bubbleRect, fArg);
}

} // namespace

void InitCompanionUI() {
    if (g_uiAttempted && g_uiReady) return;
    g_uiAttempted = true;
    BuildUiObjects();
}

void ShutdownCompanionUI() {
    UnhookWndProc();
    ReleaseAllSprites();
    g_uiReady = false;
    g_uiAttempted = false;
}

void TriggerBeatBounce(int signHint) {
    g_beatSign = (signHint != 0) ? static_cast<float>(signHint) : -g_beatSign;
    g_beatTimer = kBeatDuration;
}

void TriggerCrashShake() {
    g_crashShakeTimer = 0.58f;
}

void SetEventMood(CompanionMood mood, float durationSec) {
    g_eventMood = mood;
    g_eventMoodExpire = g_curUnscaledTime + std::max(0.5f, durationSec);
}

void ClearEventMood() {
    g_eventMood = CompanionMood::Normal;
    g_eventMoodExpire = -1.0f;
}

void CyclePreviewMood() {
    g_previewMoodIdx = (g_previewMoodIdx + 1) % (static_cast<int>(kMoodCount) + 1);
    if (g_previewMoodIdx == static_cast<int>(kMoodCount)) {
        g_previewMoodIdx = -1;
        g_previewExpire = -1.0f;
        ShowSpeechBubble(Loc(u8"[表情预览] 已恢复自动模式", "[Portrait Preview] Auto mode restored"), 2.0f);
        return;
    }
    g_previewExpire = g_curUnscaledTime + 5.0f;
    CompanionMood m = static_cast<CompanionMood>(g_previewMoodIdx);
    bool fb = false;
    ResolveSlotWithFallback(m, fb);
    std::string label = g_slots[g_previewMoodIdx].name;
    std::string msg = std::string(Loc(u8"[表情切换] ", "[Portrait] ")) + label + (fb ? Loc(u8"（回退默认立绘）", " (fallback default)") : "");
    ShowSpeechBubble(msg, 3.0f);
}

void ShowSpeechBubble(const std::string& utf8Text, float durationSec) {
    if (utf8Text.empty() || !g_uiReady) return;
    int sw = 1920, sh = 1080;
    GetScreenSize(sw, sh);
    float uiScale = std::clamp(sh / 1080.0f, 0.65f, 2.5f);

    ApplyBubbleTextLayout(utf8Text, uiScale);
    bool active = g_userVisible && GetConfig().enabled;
    void* arg[1] = { &active };
    InvokeSafe(mGoSetActive, g_bubbleGo, arg);
    g_bubbleVisible = active;
    g_bubbleExpireTime = g_curUnscaledTime + (durationSec > 0.1f ? durationSec : GetConfig().bubbleDurationSec);
}

void ToggleCompanionVisible() {
    g_userVisible = !g_userVisible;
    Log("companion_ui: F8 toggle visible -> %d", g_userVisible ? 1 : 0);
}

bool IsCompanionVisible() {
    return g_userVisible && GetConfig().enabled;
}

void SetPreStartInputLock(bool locked, const std::string& waitingNotice) {
    g_preStartInputLocked = locked;
    g_preStartWaitingNotice = waitingNotice;
}

void UpdateCompanionUI(const TrackerFrameState& state) {
    g_curUnscaledTime = state.unscaledTimeSec;
    g_isPlayingLive = state.isPlaying;
    g_isAutopilotLive = state.isAutopilot;
    g_inLevelLive = state.inLevel;

    if (!g_uiReady || !IsUnityObjectAlive(g_canvasGo)) {
        ReleaseAllSprites();
        g_uiReady = false;
        if (!BuildUiObjects()) return;
    }
    EnsureWndProcHooked();

    ULONGLONG nowMs = GetTickCount64();
    if (nowMs - g_lastExprPollMs >= 2000) {
        g_lastExprPollMs = nowMs;
        LoadOrRefreshSprites(false);
    }

    // Debounced auto-save after scroll wheel or interrupted drag
    if (g_layoutDirty && !g_isDragging && g_layoutSaveDueMs > 0 && nowMs >= g_layoutSaveDueMs) {
        g_layoutDirty = false;
        g_layoutSaveDueMs = 0;
        UpdateAndSaveLayoutConfig(g_liveIdleXNorm, g_liveIdleYNorm, g_liveAvatarHeightPx);
        g_syncedCfgX = g_liveIdleXNorm;
        g_syncedCfgY = g_liveIdleYNorm;
        g_syncedCfgH = g_liveAvatarHeightPx;
    }

    // Pick up external manual edits to config.json cleanly
    const CompanionConfig& cfg = GetConfig();
    if (!g_isDragging && !g_layoutDirty) {
        if (std::fabs(cfg.idleXNorm - g_syncedCfgX) > 0.001f ||
            std::fabs(cfg.idleYNorm - g_syncedCfgY) > 0.001f ||
            std::fabs(cfg.avatarHeightPx - g_syncedCfgH) > 0.5f) {
            g_liveIdleXNorm = cfg.idleXNorm;
            g_liveIdleYNorm = cfg.idleYNorm;
            g_liveAvatarHeightPx = cfg.avatarHeightPx;
            g_syncedCfgX = cfg.idleXNorm;
            g_syncedCfgY = cfg.idleYNorm;
            g_syncedCfgH = cfg.avatarHeightPx;
        }
    }

    bool shouldShow = g_userVisible && cfg.enabled;
    if (g_rootGo && mGoSetActive) {
        bool v = shouldShow;
        void* a[1] = { &v };
        InvokeSafe(mGoSetActive, g_rootGo, a);
    }
    if (!shouldShow) return;

    SpeechRequest req;
    if (PopSpeech(req)) {
        if (!req.mood.empty()) {
            float dur = req.durationSec > 0.1f ? req.durationSec : cfg.bubbleDurationSec;
            if (req.mood == "happy") SetEventMood(CompanionMood::Happy, dur);
            else if (req.mood == "celebrate") SetEventMood(CompanionMood::Celebrate, dur);
            else if (req.mood == "focus") SetEventMood(CompanionMood::Focus, dur);
            else if (req.mood == "sad") SetEventMood(CompanionMood::Sad, dur);
            else if (req.mood == "shock") SetEventMood(CompanionMood::Shock, dur);
            else if (req.mood == "normal") SetEventMood(CompanionMood::Normal, dur);
        }
        ShowSpeechBubble(req.text, req.durationSec);
    }

    if (g_bubbleVisible && state.unscaledTimeSec >= g_bubbleExpireTime) {
        bool hide = false;
        void* a[1] = { &hide };
        InvokeSafe(mGoSetActive, g_bubbleGo, a);
        g_bubbleVisible = false;
    }

    // Resolve active emotional expression sprite
    if (g_previewMoodIdx >= 0 && state.unscaledTimeSec >= g_previewExpire) {
        g_previewMoodIdx = -1;
    }
    CompanionMood desiredMood = state.baseMood;
    if (g_previewMoodIdx >= 0) {
        desiredMood = static_cast<CompanionMood>(g_previewMoodIdx);
    } else if (state.unscaledTimeSec < g_eventMoodExpire) {
        desiredMood = g_eventMood;
    }

    bool usedFallback = false;
    const ExprSpriteSlot& slot = ResolveSlotWithFallback(desiredMood, usedFallback);
    int desiredIdx = static_cast<int>(desiredMood);
    if (desiredIdx != g_activeAppliedSlot || slot.sprite != g_activeAppliedSprite) {
        if (g_avatarImg && mImgSetSpr && slot.sprite && slot.sprite != g_activeAppliedSprite) {
            void* spArg[1] = { slot.sprite };
            InvokeSafe(mImgSetSpr, g_avatarImg, spArg);
        }
        if (desiredIdx != g_activeAppliedSlot) {
            Log("companion_ui: mood -> %s (%s)",
                g_slots[desiredIdx].name,
                usedFallback ? (slot.loadedOwn ? slot.relFile : "companion.png fallback") : slot.relFile);
        }
        g_activeAppliedSlot = desiredIdx;
        g_activeAppliedSprite = slot.sprite;
    }

    int sw = 1920, sh = 1080;
    GetScreenSize(sw, sh);
    g_uiSw = sw;
    g_uiSh = sh;
    float uiScale = std::clamp(sh / 1080.0f, 0.65f, 2.5f);

    bool useFollowHead = (cfg.displayMode == "follow") || (state.isAutopilot && cfg.autopilotFollowHead);
    float rawAvH = std::clamp(g_liveAvatarHeightPx * uiScale, 80.0f, 650.0f);
    float avH = (useFollowHead && state.isAutopilot && state.inLevel && state.hasHeadWorldPos)
        ? std::clamp(rawAvH * 0.56f, 114.0f * uiScale, 208.0f * uiScale)
        : rawAvH;
    float aspect = (slot.texH > 0) ? (static_cast<float>(slot.texW) / static_cast<float>(slot.texH)) : 0.673f;
    float avW = avH * aspect;
    g_curAvW = avW;
    g_curAvH = avH;
    Vector2 avSize{ avW, avH };
    void* avSzArg[1] = { &avSize };
    InvokeSafe(mRectSetSize, g_avatarRect, avSzArg);

    float targetX = sw * g_liveIdleXNorm;
    float targetY = sh * g_liveIdleYNorm;
    bool trackingActive = false;

    if (!g_isDragging && useFollowHead && state.inLevel && state.hasHeadWorldPos && mCamMain && mCamW2S) {
        Il2CppObject* cam = InvokeSafe(mCamMain, nullptr, nullptr);
        if (IsUnityObjectAlive(cam)) {
            Vector3 wp = state.headWorldPos;
            void* wArgs[1] = { &wp };
            Il2CppObject* scrObj = InvokeSafe(mCamW2S, cam, wArgs);
            if (scrObj) {
                Vector3 scr = *reinterpret_cast<Vector3*>(Api().object_unbox(scrObj));
                if (scr.z > 0.1f && scr.x > -240.f && scr.x < sw + 240.f && scr.y > -240.f && scr.y < sh + 240.f) {
                    trackingActive = true;
                    Vector2 curHead{ scr.x, scr.y };
                    float headStepDt = std::clamp(state.dtSec, 0.001f, 0.05f);
                    if (state.isPlaying && g_hasPrevHead) {
                        float dx = curHead.x - g_prevHeadScr.x;
                        float dy = curHead.y - g_prevHeadScr.y;
                        float dlen = std::sqrt(dx * dx + dy * dy);
                        if (dlen > 1.2f && dlen < 160.0f) {
                            float nx = dx / dlen;
                            float ny = dy / dlen;
                            g_smoothDirScr.x = g_smoothDirScr.x * 0.84f + nx * 0.16f;
                            g_smoothDirScr.y = g_smoothDirScr.y * 0.84f + ny * 0.16f;
                            float sl = std::sqrt(g_smoothDirScr.x * g_smoothDirScr.x + g_smoothDirScr.y * g_smoothDirScr.y);
                            if (sl > 0.001f) {
                                g_smoothDirScr.x /= sl;
                                g_smoothDirScr.y /= sl;
                            }
                            // Macro direction low-pass (~0.45s time constant) so zigzags don't whiplash target offset
                            float macroA = 1.0f - std::exp(-2.2f * headStepDt);
                            g_avgDirScr.x += (nx - g_avgDirScr.x) * macroA;
                            g_avgDirScr.y += (ny - g_avgDirScr.y) * macroA;
                            float al = std::sqrt(g_avgDirScr.x * g_avgDirScr.x + g_avgDirScr.y * g_avgDirScr.y);
                            if (al > 0.001f) {
                                g_avgDirScr.x /= al;
                                g_avgDirScr.y /= al;
                            }
                        }
                    }
                    g_prevHeadScr = curHead;
                    g_hasPrevHead = true;

                    if (state.isAutopilot) {
                        // Continuous C-infinity escort offset above & slightly side of the head (ZERO quadrant flip jump!)
                        float sideBias = std::tanh(-g_avgDirScr.x * 1.8f) * (62.0f * uiScale);
                        float aboveGap = (92.0f + avH * 0.16f + 16.0f * std::fabs(g_avgDirScr.y)) * uiScale;
                        float driftX = std::cos(state.unscaledTimeSec * 1.65f) * 10.0f * uiScale;
                        float driftY = std::sin(state.unscaledTimeSec * 2.35f) * 7.5f * uiScale;
                        targetX = curHead.x + sideBias + driftX;
                        targetY = curHead.y + aboveGap + driftY;
                    } else {
                        float perpX = -g_smoothDirScr.y;
                        float perpY = g_smoothDirScr.x;
                        float behind = cfg.offsetBehindPx * uiScale;
                        float side = cfg.offsetSidePx * uiScale;
                        if (state.isPlaying) {
                            targetX = curHead.x - g_smoothDirScr.x * behind + perpX * side;
                            targetY = curHead.y - g_smoothDirScr.y * behind + perpY * side;
                        } else {
                            targetX = curHead.x - behind * 0.72f;
                            targetY = curHead.y + behind * 0.65f;
                        }
                    }
                }
            }
        }
    } else {
        g_hasPrevHead = false;
    }

    float marginX = avW * 0.52f + 8.f * uiScale;
    float marginY = avH * 0.52f + 8.f * uiScale;
    targetX = std::clamp(targetX, marginX, std::max(marginX, static_cast<float>(sw) - marginX));
    targetY = std::clamp(targetY, marginY, std::max(marginY, static_cast<float>(sh) - marginY));

    float dt = std::clamp(state.dtSec, 0.001f, 0.05f);
    if (!g_posInitialized || g_isDragging) {
        g_curX = targetX;
        g_curY = targetY;
        g_velX = 0.0f;
        g_velY = 0.0f;
        g_posInitialized = true;
    } else {
        // 2nd-order critically damped spring for smooth C1 displacement; rhythm beatBounce stays snappy downstream
        float distSq = (targetX - g_curX) * (targetX - g_curX) + (targetY - g_curY) * (targetY - g_curY);
        float omega = (trackingActive && state.isAutopilot)
            ? ((distSq > 320.0f * 320.0f) ? 15.0f : 8.8f)
            : 16.0f;
        auto smoothSpring = [&](float& val, float& vel, float target) {
            float f = omega * dt;
            float expTerm = 1.0f / (1.0f + f + 0.48f * f * f + 0.235f * f * f * f);
            float change = val - target;
            float temp = (vel + omega * change) * dt;
            vel = (vel - omega * temp) * expTerm;
            val = target + (change + temp) * expTerm;
        };
        smoothSpring(g_curX, g_velX, targetX);
        smoothSpring(g_curY, g_velY, targetY);
    }

    bool excitedMood = (desiredMood == CompanionMood::Happy || desiredMood == CompanionMood::Celebrate);
    float bobFreq = excitedMood ? 5.6f : (state.isAutopilot ? 3.8f : 2.8f);
    float bobAmp = excitedMood ? 4.5f : (state.isAutopilot ? 5.5f : 2.6f);
    float idleY = g_isDragging ? 0.0f : (std::sin(state.unscaledTimeSec * bobFreq) * bobAmp * uiScale);
    float idleBreath = 1.0f + (excitedMood ? 0.025f : 0.015f) * std::sin(state.unscaledTimeSec * 2.5f);

    float beatHopY = 0.0f;
    float beatRot = 0.0f;
    float scaleX = idleBreath;
    float scaleY = idleBreath;
    if (g_beatTimer > 0.0f) {
        g_beatTimer = std::max(0.0f, g_beatTimer - dt);
        float progress = 1.0f - (g_beatTimer / kBeatDuration);
        float env = std::sin(progress * 3.1415926f);
        beatHopY = env * cfg.clickBouncePx * uiScale;
        beatRot = (1.0f - progress) * 8.5f * g_beatSign;
        if (progress < 0.25f) {
            float sq = std::sin((progress / 0.25f) * 3.1415926f);
            scaleX += 0.08f * sq;
            scaleY -= 0.06f * sq;
        } else {
            float st = std::sin(((progress - 0.25f) / 0.75f) * 3.1415926f);
            scaleX -= 0.04f * st;
            scaleY += 0.09f * st;
        }
    }

    float shakeX = 0.0f;
    float shakeRot = 0.0f;
    if (g_crashShakeTimer > 0.0f) {
        g_crashShakeTimer = std::max(0.0f, g_crashShakeTimer - dt);
        float frac = g_crashShakeTimer / 0.58f;
        shakeX = std::sin(state.unscaledTimeSec * 58.0f) * frac * 14.0f * uiScale;
        shakeRot = std::sin(state.unscaledTimeSec * 46.0f) * frac * 13.0f;
        scaleX += 0.06f * frac;
        scaleY += 0.06f * frac;
    }

    // Dynamic scene rendering for Autopilot (color tint + blackout silhouette + 3D perspective)
    bool dynamicFx = state.isAutopilot && cfg.autopilotDynamicFx && state.inLevel && state.hasEnvVisuals;
    Color targetTint{ 1.0f, 1.0f, 1.0f, 1.0f };
    float targetPitchX = 0.0f;
    float targetYawY = 0.0f;
    float targetRollZ = 0.0f;

    if (dynamicFx) {
        targetTint = state.envTint;
        if (trackingActive && std::fabs(g_avgDirScr.x) > 0.28f) {
            g_targetFacingX = (g_avgDirScr.x < 0.0f) ? -1.0f : 1.0f;
        }

        if (g_hasPrevCamAngles) {
            float dYaw = WrapAngleDeg180(state.camYawDeg - g_prevCamYawDeg);
            float yawRate = std::clamp(dYaw / dt, -220.0f, 220.0f);
            float va = 1.0f - std::exp(-7.0f * dt);
            g_smoothCamYawVel += (yawRate - g_smoothCamYawVel) * va;
        } else {
            g_smoothCamYawVel = 0.0f;
            g_hasPrevCamAngles = true;
        }
        g_prevCamYawDeg = state.camYawDeg;

        targetPitchX = std::clamp((state.camPitchDeg - 45.0f) * 0.55f, -24.0f, 24.0f);
        targetYawY = std::clamp(g_smoothCamYawVel * 0.30f + g_avgDirScr.x * -14.0f, -34.0f, 34.0f);
        targetRollZ = std::clamp(WrapAngleDeg180(state.camRollDeg) * 0.60f + g_avgDirScr.x * -4.0f, -22.0f, 22.0f);
    } else {
        g_hasPrevCamAngles = false;
        g_smoothCamYawVel = 0.0f;
        g_targetFacingX = 1.0f;
    }

    float colDamp = (targetTint.r + targetTint.g + targetTint.b < g_curAvatarTint.r + g_curAvatarTint.g + g_curAvatarTint.b) ? 10.5f : 6.0f;
    float colA = 1.0f - std::exp(-colDamp * dt);
    g_curAvatarTint.r += (targetTint.r - g_curAvatarTint.r) * colA;
    g_curAvatarTint.g += (targetTint.g - g_curAvatarTint.g) * colA;
    g_curAvatarTint.b += (targetTint.b - g_curAvatarTint.b) * colA;
    g_curAvatarTint.a = 1.0f;
    if (g_avatarImg && mImgSetColor) {
        void* colArg[1] = { &g_curAvatarTint };
        InvokeSafe(mImgSetColor, g_avatarImg, colArg);
    }

    float perspA = 1.0f - std::exp(-11.0f * dt);
    g_smoothPitchX += (targetPitchX - g_smoothPitchX) * perspA;
    g_smoothYawY += (targetYawY - g_smoothYawY) * perspA;
    g_smoothRollZ += (targetRollZ - g_smoothRollZ) * perspA;

    float flipA = 1.0f - std::exp(-15.0f * dt);
    g_facingScaleX += (g_targetFacingX - g_facingScaleX) * flipA;
    float appliedFacing = (g_facingScaleX >= 0.0f) ? std::max(0.08f, g_facingScaleX) : std::min(-0.08f, g_facingScaleX);

    float totalRot = (beatRot * appliedFacing) + shakeRot + g_smoothRollZ;
    Vector2 rootPos{ g_curX + shakeX, g_curY + idleY + beatHopY };
    void* rpArg[1] = { &rootPos };
    InvokeSafe(mRectSetPos, g_rootRect, rpArg);

    if (g_avatarTr && mTrSetEuler) {
        Vector3 euler{ g_smoothPitchX, g_smoothYawY, totalRot };
        void* eArg[1] = { &euler };
        InvokeSafe(mTrSetEuler, g_avatarTr, eArg);
    }
    if (g_avatarTr && mTrSetScale) {
        Vector3 sc{ scaleX * appliedFacing, scaleY, 1.f };
        void* scArg[1] = { &sc };
        InvokeSafe(mTrSetScale, g_avatarTr, scArg);
    }

    if (g_bubbleVisible && g_bubbleRect) {
        float bubX = 0.0f;
        float halfBubMax = 150.0f * uiScale;
        if (rootPos.x - halfBubMax < 16.0f) bubX = (16.0f + halfBubMax) - rootPos.x;
        else if (rootPos.x + halfBubMax > sw - 16.0f) bubX = (sw - 16.0f - halfBubMax) - rootPos.x;

        float bubY = avH * 0.52f + 4.0f * uiScale;
        if (rootPos.y + bubY + 85.0f * uiScale > sh - 12.0f) {
            bubY = -(avH * 0.55f + 64.0f * uiScale);
        }
        Vector2 bPos{ bubX, bubY };
        void* bpArg[1] = { &bPos };
        InvokeSafe(mRectSetPos, g_bubbleRect, bpArg);
    }
}

} // namespace dlcomp
