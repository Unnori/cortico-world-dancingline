#pragma once

#include <cstdint>
#include <string>
#include <vector>

namespace dlcomp {

struct CompanionConfig {
    bool enabled = true;
    std::string author = u8"云纪";
    std::string language = "auto"; // "auto" | "zh" | "en"
    std::string displayMode = "corner"; // "corner" (fixed screen corner) | "follow"
    std::string spriteRelPath = "dl_companion\\sprites\\companion.png";
    std::string expressionsRelDir = "dl_companion\\sprites\\expressions";
    float avatarHeightPx = 220.0f;
    float offsetBehindPx = 92.0f;
    float offsetSidePx = 68.0f;
    float idleXNorm = 0.915f;
    float idleYNorm = 0.21f;
    float clickBouncePx = 16.0f;
    float lookaheadSec = 2.6f;
    int burstMinClicks = 3;
    float burstWindowSec = 1.15f;
    float straightMinSec = 5.2f;
    float bubbleDurationSec = 3.2f;
    float warningCooldownSec = 3.8f;
    bool localGameplayCues = true;
    bool localReactionBubbles = true;
    std::string playMode = "companion"; // "companion" | "autopilot"
    bool autopilotRiskAccepted = false;
    bool autopilotDynamicFx = true;
    bool autopilotFollowHead = true;
    bool autopilotAutoStart = false;
    bool wsBridgeEnabled = true;
    std::string bridgeDiscoveryName = "dancingline-bridge.json";
};

struct PlaybookExecStep {
    float timeSec = 0.0f;
    std::string action = "tap"; // "tap" | "revive" | "pause"
    std::string note;
};

struct PlaybookScriptState {
    std::string levelKey;
    int revision = 0;
    bool ready = false;
    std::string onCrash = "wait"; // "wait" | "revive" | "pause"
    int maxRevives = 0;
    uint64_t versionSeq = 0;
    std::vector<PlaybookExecStep> steps;
};

struct ExecControlCmd {
    std::string action; // "start" | "retry" | "revive" | "pause" | "resume" | "exit_to_menu"
    std::string levelKey;
};

struct SpeechRequest {
    std::string text;
    float durationSec = 3.2f;
    std::string source; // "local" | "remote"
    std::string mood;   // optional expression override
};

struct TemplateVars {
    std::string level;
    std::string levelTitle;
    int percent = 0;
    float timeSec = 0.0f;
    int diamonds = 0;
    int crowns = 0;
};

struct PercentCue {
    int percent = 0;
    std::string text;
};

struct LevelLineSet {
    std::vector<std::string> levelStart;
    std::vector<std::string> upcomingBurst;
    std::vector<std::string> longStraight;
    std::vector<std::string> diamondCollected;
    std::vector<std::string> diamondMissed;
    std::vector<std::string> crownCollected;
    std::vector<std::string> crash;
    std::vector<PercentCue> percents;
};

void InitBridgeIO();
void ShutdownBridgeIO();
void PollReloadConfigs(); // Fast timestamp check on main thread or periodic tick

const CompanionConfig& GetConfig();
std::string GetResolvedLanguage(); // "zh" | "en"
bool IsEnglish();
inline const char* Loc(const char* zh, const char* en) { return IsEnglish() ? en : zh; }
void UpdateAndSaveLayoutConfig(float idleXNorm, float idleYNorm, float avatarHeightPx);
void UpdateAndSavePlayModeConfig(const std::string& playMode, bool riskAccepted);
std::string ResolveCompanionAssetPath(const std::string& relOrAbs);

// Pick a template line for category (checks level-specific override then default, or dedicated autopilot bank)
std::string PickLine(const std::string& levelKey, const std::string& levelTitle,
                     const std::string& category, const TemplateVars& vars, bool isAutopilot = false);
std::vector<PercentCue> GetLevelPercentCues(const std::string& levelKey, const std::string& levelTitle);

// Queue bubble speech cleanly (local or remote commands from WebSocket)
void QueueSpeech(const std::string& text, float durationSec = -1.0f,
                 const std::string& source = "local", const std::string& mood = "");
bool PopSpeech(SpeechRequest& out);

// Emit key gameplay event ONLY (writes to dl_companion/events.jsonl + optional WebSocket bridge)
void EmitKeyEvent(const std::string& type, const std::string& jsonFieldsFragment);
void SetCurrentStateJson(const std::string& stateJson);
void SetLevelCatalogJson(const std::string& catalogJson, bool pushNow = true);
bool IsWsBridgeConnected();
bool ShouldFallbackAutopilotToCompanion(uint64_t disconnectGraceMs = 1500, uint64_t bootGraceMs = 3000);

// Playbook script & Autopilot execution controls
void ClearPlaybookScript(const std::string& levelKey = "");
bool CopyPlaybookScriptSnapshot(const std::string& levelKey, PlaybookScriptState& out);
bool PopExecControl(ExecControlCmd& out);

std::string JsonEscape(const std::string& s);

} // namespace dlcomp
