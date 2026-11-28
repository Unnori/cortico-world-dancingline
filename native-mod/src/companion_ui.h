#pragma once

#include "il2cpp_bridge.h"
#include <string>

namespace dlcomp {

enum class CompanionMood {
    Normal = 0,
    Focus,
    Happy,
    Celebrate,
    Sad,
    Shock
};

struct TrackerFrameState {
    bool inLevel = false;
    bool isPlaying = false;
    bool isPaused = false;
    bool isAutopilot = false;
    bool hasHeadWorldPos = false;
    Vector3 headWorldPos{ 0.f, 0.f, 0.f };
    int direction = 0;
    float timeSec = 0.0f;
    float dtSec = 0.016f;
    float unscaledTimeSec = 0.0f;
    CompanionMood baseMood = CompanionMood::Normal;
    bool hasEnvVisuals = false;
    Color envTint{ 1.f, 1.f, 1.f, 1.f };
    float envBrightness = 1.0f;
    float camYawDeg = 0.0f;
    float camPitchDeg = 0.0f;
    float camRollDeg = 0.0f;
};

void InitCompanionUI();
void ShutdownCompanionUI();
void UpdateCompanionUI(const TrackerFrameState& state);

void TriggerBeatBounce(int signHint = 0);
void TriggerCrashShake();
void SetEventMood(CompanionMood mood, float durationSec);
void ClearEventMood();
void CyclePreviewMood();

void ShowSpeechBubble(const std::string& utf8Text, float durationSec);
void ToggleCompanionVisible();
bool IsCompanionVisible();
void SetPreStartInputLock(bool locked, const std::string& waitingNotice = "");

} // namespace dlcomp
