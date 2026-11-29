#include "bridge_io.h"
#include "il2cpp_bridge.h"

#include <winhttp.h>
#include <share.h>
#include <cstdio>
#include <cstring>
#include <cstdlib>
#include <cctype>
#include <deque>
#include <algorithm>
#include <random>
#include <unordered_map>

#pragma comment(lib, "winhttp.lib")

namespace dlcomp {

namespace {

// Minimal RFC 8259 UTF-8 JSON value representation
struct JsonVal {
    enum Type { JNull, JBool, JNum, JStr, JArr, JObj } type = JNull;
    bool bval = false;
    double nval = 0.0;
    std::string sval;
    std::vector<JsonVal> arr;
    std::vector<std::pair<std::string, JsonVal>> obj;

    const JsonVal* Get(const char* key) const {
        if (type != JObj) return nullptr;
        for (const auto& kv : obj) {
            if (kv.first == key) return &kv.second;
        }
        return nullptr;
    }
    std::string AsStr(const std::string& def = "") const {
        return (type == JStr) ? sval : def;
    }
    double AsNum(double def = 0.0) const {
        return (type == JNum) ? nval : def;
    }
    bool AsBool(bool def = false) const {
        return (type == JBool) ? bval : def;
    }
};

struct JsonParser {
    const char* p;
    const char* end;

    void SkipWs() {
        while (p < end && (*p == ' ' || *p == '\t' || *p == '\r' || *p == '\n')) ++p;
    }

    static void AppendUtf8(std::string& out, uint32_t cp) {
        if (cp <= 0x7F) {
            out.push_back(static_cast<char>(cp));
        } else if (cp <= 0x7FF) {
            out.push_back(static_cast<char>(0xC0 | ((cp >> 6) & 0x1F)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        } else if (cp <= 0xFFFF) {
            out.push_back(static_cast<char>(0xE0 | ((cp >> 12) & 0x0F)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        } else {
            out.push_back(static_cast<char>(0xF0 | ((cp >> 18) & 0x07)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 12) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | ((cp >> 6) & 0x3F)));
            out.push_back(static_cast<char>(0x80 | (cp & 0x3F)));
        }
    }

    bool ParseHex4(uint32_t& out) {
        if (end - p < 4) return false;
        out = 0;
        for (int i = 0; i < 4; ++i) {
            char c = *p++;
            out <<= 4;
            if (c >= '0' && c <= '9') out |= (c - '0');
            else if (c >= 'a' && c <= 'f') out |= (c - 'a' + 10);
            else if (c >= 'A' && c <= 'F') out |= (c - 'A' + 10);
            else return false;
        }
        return true;
    }

    bool ParseString(std::string& out) {
        if (p >= end || *p != '"') return false;
        ++p;
        out.clear();
        while (p < end) {
            char c = *p++;
            if (c == '"') return true;
            if (c == '\\') {
                if (p >= end) return false;
                char esc = *p++;
                switch (esc) {
                    case '"': out.push_back('"'); break;
                    case '\\': out.push_back('\\'); break;
                    case '/': out.push_back('/'); break;
                    case 'b': out.push_back('\b'); break;
                    case 'f': out.push_back('\f'); break;
                    case 'n': out.push_back('\n'); break;
                    case 'r': out.push_back('\r'); break;
                    case 't': out.push_back('\t'); break;
                    case 'u': {
                        uint32_t cp = 0;
                        if (!ParseHex4(cp)) return false;
                        if (cp >= 0xD800 && cp <= 0xDBFF && end - p >= 6 && p[0] == '\\' && p[1] == 'u') {
                            p += 2;
                            uint32_t low = 0;
                            if (ParseHex4(low) && low >= 0xDC00 && low <= 0xDFFF) {
                                cp = 0x10000 + (((cp - 0xD800) << 10) | (low - 0xDC00));
                            }
                        }
                        AppendUtf8(out, cp);
                        break;
                    }
                    default: out.push_back(esc); break;
                }
            } else {
                out.push_back(c);
            }
        }
        return false;
    }

    bool ParseValue(JsonVal& out) {
        SkipWs();
        if (p >= end) return false;
        char c = *p;
        if (c == '"') {
            out.type = JsonVal::JStr;
            return ParseString(out.sval);
        }
        if (c == '{') {
            ++p;
            out.type = JsonVal::JObj;
            SkipWs();
            if (p < end && *p == '}') { ++p; return true; }
            while (p < end) {
                SkipWs();
                std::string k;
                if (!ParseString(k)) return false;
                SkipWs();
                if (p >= end || *p != ':') return false;
                ++p;
                JsonVal v;
                if (!ParseValue(v)) return false;
                out.obj.emplace_back(std::move(k), std::move(v));
                SkipWs();
                if (p < end && *p == ',') { ++p; continue; }
                if (p < end && *p == '}') { ++p; return true; }
                return false;
            }
            return false;
        }
        if (c == '[') {
            ++p;
            out.type = JsonVal::JArr;
            SkipWs();
            if (p < end && *p == ']') { ++p; return true; }
            while (p < end) {
                JsonVal v;
                if (!ParseValue(v)) return false;
                out.arr.push_back(std::move(v));
                SkipWs();
                if (p < end && *p == ',') { ++p; continue; }
                if (p < end && *p == ']') { ++p; return true; }
                return false;
            }
            return false;
        }
        if (c == 't' && end - p >= 4 && memcmp(p, "true", 4) == 0) {
            p += 4; out.type = JsonVal::JBool; out.bval = true; return true;
        }
        if (c == 'f' && end - p >= 5 && memcmp(p, "false", 5) == 0) {
            p += 5; out.type = JsonVal::JBool; out.bval = false; return true;
        }
        if (c == 'n' && end - p >= 4 && memcmp(p, "null", 4) == 0) {
            p += 4; out.type = JsonVal::JNull; return true;
        }
        if (c == '-' || (c >= '0' && c <= '9')) {
            char* endPtr = nullptr;
            double num = strtod(p, &endPtr);
            if (endPtr == p) return false;
            p = endPtr;
            out.type = JsonVal::JNum;
            out.nval = num;
            return true;
        }
        return false;
    }
};

bool ParseJson(const std::string& text, JsonVal& out) {
    JsonParser jp{ text.data(), text.data() + text.size() };
    return jp.ParseValue(out);
}

CRITICAL_SECTION g_ioCs;
bool g_ioInit = false;
volatile LONG g_shuttingDown = 0;

CompanionConfig g_cfg;
uint64_t g_cfgWriteTime = 0;
uint64_t g_linesWriteTime = 0;
ULONGLONG g_lastReloadCheckMs = 0;

std::vector<std::string> g_greetings;
std::vector<std::string> g_greetingsEn;
LevelLineSet g_defaultLines;
LevelLineSet g_defaultLinesEn;
LevelLineSet g_autopilotLines;
LevelLineSet g_builtinAutopilotFallback;
LevelLineSet g_builtinAutopilotFallbackEn;
bool g_linesOverriddenFromFileOrWs = false;
std::unordered_map<std::string, LevelLineSet> g_levelLines;
std::unordered_map<std::string, std::string> g_lastPickedLine;
std::mt19937 g_lineRng(static_cast<unsigned int>(GetTickCount64() ^ GetCurrentProcessId()));

std::deque<SpeechRequest> g_speechQueue;
std::deque<std::string> g_wsOutQueue;
PlaybookScriptState g_playbookScript;
uint64_t g_scriptVersionCounter = 0;
std::deque<ExecControlCmd> g_execControlQueue;
std::string g_currentStateJson = "{\"type\":\"state\",\"in_level\":false,\"phase\":\"menu\"}";
std::string g_lastSentStateJson;
std::string g_levelCatalogJson;
FILE* g_eventsFile = nullptr;
uint64_t g_eventSeq = 0;
HANDLE g_wsThread = nullptr;
HANDLE g_wsSendEvent = nullptr;
HANDLE g_wsStopEvent = nullptr;
HANDLE g_wsLostEvent = nullptr;
volatile LONG g_wsConnected = 0;
volatile LONG g_wsEverConnected = 0;
volatile LONG g_wsGracefulBye = 0;
volatile LONGLONG g_ioInitMs = 0;
volatile LONGLONG g_wsLastDisconnectedMs = 0;
volatile LONGLONG g_wsLastRxMs = 0;

uint64_t GetEpochMs() {
    FILETIME ft;
    GetSystemTimeAsFileTime(&ft);
    ULARGE_INTEGER ui;
    ui.LowPart = ft.dwLowDateTime;
    ui.HighPart = ft.dwHighDateTime;
    return (ui.QuadPart - 116444736000000000ULL) / 10000ULL;
}

void ReadStrList(const JsonVal* obj, const char* key, std::vector<std::string>& dst) {
    const JsonVal* arr = obj ? obj->Get(key) : nullptr;
    if (!arr) return;
    if (arr->type == JsonVal::JArr) {
        dst.clear();
        for (const auto& it : arr->arr) {
            if (it.type == JsonVal::JStr && !it.sval.empty()) dst.push_back(it.sval);
        }
    } else if (arr->type == JsonVal::JStr && !arr->sval.empty()) {
        dst.clear();
        dst.push_back(arr->sval);
    }
}

void ParseLevelLineSet(const JsonVal& obj, LevelLineSet& out) {
    ReadStrList(&obj, "level_start", out.levelStart);
    ReadStrList(&obj, "upcoming_burst", out.upcomingBurst);
    ReadStrList(&obj, "long_straight", out.longStraight);
    ReadStrList(&obj, "diamond_collected", out.diamondCollected);
    ReadStrList(&obj, "diamond_missed", out.diamondMissed);
    ReadStrList(&obj, "crown_collected", out.crownCollected);
    ReadStrList(&obj, "crash", out.crash);

    const JsonVal* percs = obj.Get("percents");
    if (percs && percs->type == JsonVal::JArr) {
        out.percents.clear();
        for (const auto& item : percs->arr) {
            if (item.type != JsonVal::JObj) continue;
            const JsonVal* pct = item.Get("percent");
            const JsonVal* txt = item.Get("text");
            if (pct && pct->type == JsonVal::JNum && txt && txt->type == JsonVal::JStr && !txt->sval.empty()) {
                out.percents.push_back({ static_cast<int>(pct->nval + 0.5), txt->sval });
            }
        }
    }
}

void InitBuiltInFallbackLines() {
    g_greetings = {
        u8"伴侣已就位！今天也要跟着节奏冲线嘛？",
        u8"角落陪玩模式启动完毕！挑首曲子咱就出发~",
        u8"耳朵竖好啦！随时准备陪你听拍点节奏～"
    };
    g_defaultLines = LevelLineSet{};
    g_defaultLines.levelStart = {
        u8"音乐响起！我在角落陪着你，第一拍稳住～",
        u8"发车啦！跟着主旋律呼吸，手感慢慢就热起来了！",
        u8"准备就绪！前面的弯道交给手感和耳朵吧～"
    };
    g_defaultLines.upcomingBurst = {
        u8"前方高能连点！集中注意力别抢拍！",
        u8"前面鼓点变密啦，手指准备连拍！",
        u8"连续急弯预警！跟着节奏哒哒哒！",
        u8"密拍段快到了，指尖轻点别慌张～"
    };
    g_defaultLines.longStraight = {
        u8"前方长直道，先喘口气别乱按哦～",
        u8"长直道摸鱼时间～听听音乐放松下手指~",
        u8"直道平稳巡航中，趁现在调整下节奏感～"
    };
    g_defaultLines.diamondCollected = {
        u8"漂亮！第 {diamonds} 颗钻石稳稳拿下！",
        u8"好准的走位，钻石已收下（{diamonds} 颗）～",
        u8"顺手揣兜里！{percent}% 进账一颗亮晶晶～",
        u8"卡点太丝滑了，这颗钻石归咱了！"
    };
    g_defaultLines.diamondMissed = {
        u8"哎呀，{percent}% 那颗小钻石擦肩而过啦～",
        u8"前面错过一颗钻石，没事咱先稳住路线！",
        u8"小钻溜走一颗不要紧，后面节奏更重要～",
        u8"这颗钻石偏了一点点，下次记准拍点再来拿！"
    };
    g_defaultLines.crownCollected = {
        u8"皇冠到手（{crowns}/3）！！这把节奏超稳！",
        u8"哇塞，第 {crowns} 颗皇冠直接拿下！！",
        u8"叮——王者加冕！{crowns}/3 皇冠亮闪闪入袋！",
        u8"这路线太帅了！稳稳抱走第 {crowns} 颗皇冠～"
    };
    g_defaultLines.crash = {
        u8"哎呀，在 {percent}% ({time}s) 不小心失误了！再来一把？",
        u8"差一点点！{percent}% 这里下回注意点，咱继续冲～",
        u8"停在 {percent}% 啦，刚刚那段其实已经很近了，再试一局！",
        u8"别急别急，记下 {percent}% 这个拐点，下把稳稳过～"
    };

    g_builtinAutopilotFallback = LevelLineSet{};
    g_builtinAutopilotFallback.levelStart = {
        u8"方向盘交给我啦！系好安全带，看我带头冲线~",
        u8"接管成功！竖起耳朵听拍点，这把我来领跑！",
        u8"秘籍在手！跟着节拍出发，全钻满冠冲鸭～"
    };
    g_builtinAutopilotFallback.upcomingBurst = {
        u8"前方高能连点段，看我连续过弯别眨眼！",
        u8"鼓点密起来了！看我哒哒哒一串飘过去～",
        u8"快节奏急弯来啦，指尖雷达全功率运转中！"
    };
    g_builtinAutopilotFallback.longStraight = {
        u8"大直道巡航模式启动～顺便打个气加油~",
        u8"前面直道宽敞，我先顺风滑行歇口气呀~",
        u8"超长直道稳如泰山，偷偷欣赏一下风景～"
    };
    g_builtinAutopilotFallback.diamondCollected = {
        u8"这颗钻石我顺手捞走啦！（第 {diamonds} 颗）",
        u8"走位还行嘛，第 {diamonds} 颗钻石稳稳到手～",
        u8"叮咚！{percent}% 这颗闪亮钻石准时入袋（{diamonds}）！",
        u8"擦着中心线咬住啦，钻石 +{diamonds}～"
    };
    g_builtinAutopilotFallback.diamondMissed = {
        u8"唔，刚才光顾着盯路没够着那颗钻，小迷糊了一下～",
        u8"糟，{percent}% 那颗小钻擦边溜走了！下把补回来～",
        u8"咦？差了一丁点没吸到那颗钻石，下轮微调下拍点！",
        u8"这里偏半拍错过小钻了，先保主线继续往前冲！"
    };
    g_builtinAutopilotFallback.crownCollected = {
        u8"皇冠到手（{crowns}/3）！看我这波代跑帅不帅！",
        u8"叮！第 {crowns} 颗皇冠我亲自拿下啦～",
        u8"{percent}% 王冠稳稳入怀！（{crowns}/3）离三星更近一步～",
        u8"漂亮切线！第 {crowns} 颗皇冠收入囊中！"
    };
    g_builtinAutopilotFallback.crash = {
        u8"唔啊——在 {percent}% ({time}s) 翻车了！让我研究下刚才偏在哪～",
        u8"哎哟我在 {percent}% 没拐过弯！记下来改秘籍去～",
        u8"停在 {percent}% 啦，我先看看偏航轨迹再微调一版！",
        u8"差一步就稳住了！{percent}% 的节拍我来复盘修正～"
    };
    g_autopilotLines = g_builtinAutopilotFallback;

    g_greetingsEn = {
        "Companion online! Ready to follow the beat—pick any track!",
        "Standing by in the corner! Let us listen closely and roll~",
        "All tuned up and ready! Jump into any level whenever you like!"
    };
    g_defaultLinesEn = LevelLineSet{};
    g_defaultLinesEn.levelStart = {
        "Music starts! Stay steady on beat one—I am right here with you~",
        "Here we go! Catch the intro pulse and nail the first turn!",
        "Ready to roll! Let your ears and rhythm lead the way~"
    };
    g_defaultLinesEn.upcomingBurst = {
        "Fast tap burst ahead! Stay sharp and do not rush!",
        "Drum hits picking up speed—fingers ready!",
        "Quick consecutive turns coming up! Lock onto the beat!",
        "Dense rhythm cluster incoming—keep a steady pulse~"
    };
    g_defaultLinesEn.longStraight = {
        "Long straight ahead—breathe and hold steady~",
        "Cruising down an open straightaway—enjoy the melody!",
        "Nice wide straight ahead—relax half a beat before the next turn."
    };
    g_defaultLinesEn.diamondCollected = {
        "Nice! Diamond #{diamonds} locked in cleanly!",
        "Spot-on corner! Grabbed diamond #{diamonds}!",
        "Ding! Crystal pickup at {percent}% ({diamonds} total)!",
        "So smooth—another sparkling diamond secured!"
    };
    g_defaultLinesEn.diamondMissed = {
        "Ooh, slipped past a diamond around {percent}%~",
        "Missed one gem—stay focused on the main path first!",
        "Just half a beat wide—catch that diamond next run!",
        "Stay steady on the line; we can snag that gem next pass!"
    };
    g_defaultLinesEn.crownCollected = {
        "Crown #{crowns}/3 collected!! Clean rhythm!",
        "Awesome—grabbed crown #{crowns}/3!!",
        "Crowned at {percent}% ({crowns}/3)! Keep pushing!",
        "Sharp timing! Crown #{crowns}/3 is ours~"
    };
    g_defaultLinesEn.crash = {
        "Oops, slipped at {percent}% ({time}s)! Ready for another go?",
        "So close! Remember that turn at {percent}% for the next run.",
        "Stopped at {percent}%—you were right on pace just before that!",
        "Note that corner around {time}s and jump right back in!"
    };

    g_builtinAutopilotFallbackEn = LevelLineSet{};
    g_builtinAutopilotFallbackEn.levelStart = {
        "Taking the wheel! Following the Guide Path into the rhythm~",
        "Playbook loaded! Listening closely to every beat—let us roll!",
        "Autopilot engaged! Tracking the official Guide Path from beat one!"
    };
    g_builtinAutopilotFallbackEn.upcomingBurst = {
        "Rapid tap burst ahead—watch these sharp turns!",
        "Tempo rising—locking onto consecutive beat corners!",
        "Dense tap cluster incoming—holding tight to the line!"
    };
    g_builtinAutopilotFallbackEn.longStraight = {
        "Cruising the long straight—waiting smoothly for the next beat.",
        "Open straightaway—eyes on the upcoming turn marker.",
        "Steady glide ahead—listening closely to the melody~"
    };
    g_builtinAutopilotFallbackEn.diamondCollected = {
        "Grabbed diamond #{diamonds} right on route!",
        "Clean pickup! Diamond #{diamonds} secured at {percent}%!",
        "Right along the guide line—diamond +{diamonds}!"
    };
    g_builtinAutopilotFallbackEn.diamondMissed = {
        "Slipped past a diamond near {percent}%—checking if it lies off-guide!",
        "Missed one gem around {percent}%—staying steady on main route."
    };
    g_builtinAutopilotFallbackEn.crownCollected = {
        "Crown #{crowns}/3 secured on the run!",
        "Ding! Crown #{crowns}/3 collected at {percent}%!"
    };
    g_builtinAutopilotFallbackEn.crash = {
        "Drifted out at {percent}% ({time}s)—inspecting the local window!",
        "Stopped at {percent}% ({time}s)—checking drift & breaks now."
    };
}

bool IsLineSetEmpty(const LevelLineSet& set) {
    return set.levelStart.empty()
        && set.upcomingBurst.empty()
        && set.longStraight.empty()
        && set.diamondCollected.empty()
        && set.diamondMissed.empty()
        && set.crownCollected.empty()
        && set.crash.empty();
}

void ApplyLinesJson(const JsonVal& root, bool fromRemoteOrCustom) {
    if (root.type != JsonVal::JObj) return;
    ReadStrList(&root, "greeting", g_greetings);
    if (const JsonVal* def = root.Get("default")) {
        if (def->type == JsonVal::JObj) {
            ReadStrList(def, "greeting", g_greetings);
            ParseLevelLineSet(*def, g_defaultLines);
        }
    }
    if (const JsonVal* ap = root.Get("autopilot")) {
        if (ap->type == JsonVal::JObj) {
            LevelLineSet parsed;
            ParseLevelLineSet(*ap, parsed);
            g_autopilotLines = std::move(parsed);
        }
    } else if (IsLineSetEmpty(g_defaultLines)) {
        g_autopilotLines = LevelLineSet{};
    } else {
        g_autopilotLines = g_builtinAutopilotFallback;
    }
    if (const JsonVal* lvls = root.Get("levels")) {
        if (lvls->type == JsonVal::JObj) {
            g_levelLines.clear();
            for (const auto& kv : lvls->obj) {
                if (kv.second.type == JsonVal::JObj) {
                    LevelLineSet set;
                    ParseLevelLineSet(kv.second, set);
                    g_levelLines[kv.first] = std::move(set);
                }
            }
        }
    }
    const auto* bundledV = root.Get("bundled_default");
    const bool isBundledNeutral = (bundledV && bundledV->AsBool(false));
    if (fromRemoteOrCustom) {
        g_linesOverriddenFromFileOrWs = !isBundledNeutral;
    }
}

void LoadConfigFile() {
    std::string cfgPath = GetCompanionDir() + "\\config.json";
    uint64_t wt = 0;
    if (!GetFileWriteTime64(cfgPath, wt) || wt == g_cfgWriteTime) return;
    std::string txt;
    if (!ReadFileText(cfgPath, txt)) return;
    JsonVal root;
    if (!ParseJson(txt, root) || root.type != JsonVal::JObj) {
        Log("bridge_io: failed parsing config.json");
        return;
    }
    g_cfgWriteTime = wt;
    EnterCriticalSection(&g_ioCs);
    if (const auto* v = root.Get("enabled")) g_cfg.enabled = v->AsBool(g_cfg.enabled);
    if (const auto* v = root.Get("author")) {
        std::string a = v->AsStr("");
        if (!a.empty()) g_cfg.author = a;
    }
    if (const auto* v = root.Get("language")) {
        std::string lg = v->AsStr(g_cfg.language);
        if (lg == "auto" || lg == "zh" || lg == "en") g_cfg.language = lg;
    }
    if (const auto* v = root.Get("display_mode")) g_cfg.displayMode = v->AsStr(g_cfg.displayMode);
    if (const auto* v = root.Get("companion_sprite")) g_cfg.spriteRelPath = v->AsStr(g_cfg.spriteRelPath);
    if (const auto* v = root.Get("expressions_dir")) g_cfg.expressionsRelDir = v->AsStr(g_cfg.expressionsRelDir);
    if (const auto* v = root.Get("avatar_height_px")) g_cfg.avatarHeightPx = static_cast<float>(v->AsNum(g_cfg.avatarHeightPx));
    if (const auto* v = root.Get("offset_behind_px")) g_cfg.offsetBehindPx = static_cast<float>(v->AsNum(g_cfg.offsetBehindPx));
    if (const auto* v = root.Get("offset_side_px")) g_cfg.offsetSidePx = static_cast<float>(v->AsNum(g_cfg.offsetSidePx));
    if (const auto* v = root.Get("idle_x_norm")) g_cfg.idleXNorm = static_cast<float>(v->AsNum(g_cfg.idleXNorm));
    if (const auto* v = root.Get("idle_y_norm")) g_cfg.idleYNorm = static_cast<float>(v->AsNum(g_cfg.idleYNorm));
    if (const auto* v = root.Get("click_bounce_px")) g_cfg.clickBouncePx = static_cast<float>(v->AsNum(g_cfg.clickBouncePx));
    if (const auto* v = root.Get("lookahead_sec")) g_cfg.lookaheadSec = static_cast<float>(v->AsNum(g_cfg.lookaheadSec));
    if (const auto* v = root.Get("burst_min_clicks")) g_cfg.burstMinClicks = static_cast<int>(v->AsNum(g_cfg.burstMinClicks));
    if (const auto* v = root.Get("burst_window_sec")) g_cfg.burstWindowSec = static_cast<float>(v->AsNum(g_cfg.burstWindowSec));
    if (const auto* v = root.Get("straight_min_sec")) g_cfg.straightMinSec = static_cast<float>(v->AsNum(g_cfg.straightMinSec));
    if (const auto* v = root.Get("bubble_duration_sec")) g_cfg.bubbleDurationSec = static_cast<float>(v->AsNum(g_cfg.bubbleDurationSec));
    if (const auto* v = root.Get("warning_cooldown_sec")) g_cfg.warningCooldownSec = static_cast<float>(v->AsNum(g_cfg.warningCooldownSec));
    if (const auto* v = root.Get("local_gameplay_cues")) g_cfg.localGameplayCues = v->AsBool(g_cfg.localGameplayCues);
    if (const auto* v = root.Get("local_reaction_bubbles")) g_cfg.localReactionBubbles = v->AsBool(g_cfg.localReactionBubbles);
    if (const auto* v = root.Get("play_mode")) {
        std::string pm = v->AsStr(g_cfg.playMode);
        if (pm == "companion" || pm == "autopilot") g_cfg.playMode = pm;
    }
    if (const auto* v = root.Get("autopilot_risk_accepted")) g_cfg.autopilotRiskAccepted = v->AsBool(g_cfg.autopilotRiskAccepted);
    if (const auto* v = root.Get("autopilot_dynamic_fx")) g_cfg.autopilotDynamicFx = v->AsBool(g_cfg.autopilotDynamicFx);
    if (const auto* v = root.Get("autopilot_follow_head")) g_cfg.autopilotFollowHead = v->AsBool(g_cfg.autopilotFollowHead);
    if (const auto* v = root.Get("autopilot_auto_start")) g_cfg.autopilotAutoStart = v->AsBool(g_cfg.autopilotAutoStart);
    if (const auto* v = root.Get("ws_bridge_enabled")) g_cfg.wsBridgeEnabled = v->AsBool(g_cfg.wsBridgeEnabled);
    if (const auto* v = root.Get("bridge_discovery_name")) g_cfg.bridgeDiscoveryName = v->AsStr(g_cfg.bridgeDiscoveryName);
    LeaveCriticalSection(&g_ioCs);
    Log("bridge_io: loaded config.json (height=%.0f, lookahead=%.1fs, mode=%s, ws=%d)",
        g_cfg.avatarHeightPx, g_cfg.lookaheadSec, g_cfg.playMode.c_str(), g_cfg.wsBridgeEnabled ? 1 : 0);
}

void LoadLinesFile() {
    std::string linesPath = GetCompanionDir() + "\\lines.json";
    uint64_t wt = 0;
    if (!GetFileWriteTime64(linesPath, wt) || wt == g_linesWriteTime) return;
    std::string txt;
    if (!ReadFileText(linesPath, txt)) return;
    JsonVal root;
    if (!ParseJson(txt, root) || root.type != JsonVal::JObj) {
        Log("bridge_io: failed parsing lines.json");
        return;
    }
    g_linesWriteTime = wt;
    EnterCriticalSection(&g_ioCs);
    ApplyLinesJson(root, true);
    LeaveCriticalSection(&g_ioCs);
    Log("bridge_io: loaded lines.json (%zu level overrides)", g_levelLines.size());
}

std::string SubstituteVars(std::string s, const TemplateVars& vars) {
    auto replaceAll = [&](const char* key, const std::string& val) {
        size_t pos = 0;
        size_t klen = strlen(key);
        while ((pos = s.find(key, pos)) != std::string::npos) {
            s.replace(pos, klen, val);
            pos += val.size();
        }
    };
    char timeBuf[32];
    snprintf(timeBuf, sizeof(timeBuf), "%.1f", vars.timeSec);
    replaceAll("{level}", vars.level);
    replaceAll("{level_title}", vars.levelTitle.empty() ? vars.level : vars.levelTitle);
    replaceAll("{percent}", std::to_string(vars.percent));
    replaceAll("{time}", timeBuf);
    replaceAll("{diamonds}", std::to_string(vars.diamonds));
    replaceAll("{crowns}", std::to_string(vars.crowns));
    return s;
}

const std::vector<std::string>* SelectCategoryVec(const LevelLineSet& set, const std::string& cat) {
    if (cat == "level_start" && !set.levelStart.empty()) return &set.levelStart;
    if (cat == "upcoming_burst" && !set.upcomingBurst.empty()) return &set.upcomingBurst;
    if (cat == "long_straight" && !set.longStraight.empty()) return &set.longStraight;
    if (cat == "diamond_collected" && !set.diamondCollected.empty()) return &set.diamondCollected;
    if (cat == "diamond_missed" && !set.diamondMissed.empty()) return &set.diamondMissed;
    if (cat == "crown_collected" && !set.crownCollected.empty()) return &set.crownCollected;
    if (cat == "crash" && !set.crash.empty()) return &set.crash;
    return nullptr;
}

void HandleRemoteCommand(const std::string& msg) {
    JsonVal root;
    if (!ParseJson(msg, root) || root.type != JsonVal::JObj) return;
    const JsonVal* typeV = root.Get("type");
    if (!typeV || typeV->type != JsonVal::JStr) return;
    const std::string& type = typeV->sval;

    if (type == "say") {
        std::string txt = root.Get("text") ? root.Get("text")->AsStr() : "";
        float dur = root.Get("duration_sec") ? static_cast<float>(root.Get("duration_sec")->AsNum(3.8)) : 3.8f;
        std::string mood = root.Get("mood") ? root.Get("mood")->AsStr() : "";
        if (!txt.empty()) {
            QueueSpeech(txt, dur, "remote", mood);
            Log("WS Bridge cmd say: %s (mood=%s)", txt.c_str(), mood.empty() ? "-" : mood.c_str());
        }
    } else if (type == "set_lines") {
        EnterCriticalSection(&g_ioCs);
        const JsonVal* payload = root.Get("lines") ? root.Get("lines") : &root;
        ApplyLinesJson(*payload, true);
        LeaveCriticalSection(&g_ioCs);
        Log("WS Bridge cmd set_lines applied");
    } else if (type == "set_config") {
        const JsonVal* cfgObj = root.Get("config") ? root.Get("config") : &root;
        if (cfgObj->type == JsonVal::JObj) {
            EnterCriticalSection(&g_ioCs);
            if (const auto* v = cfgObj->Get("language")) {
                std::string lg = v->AsStr(g_cfg.language);
                if (lg == "auto" || lg == "zh" || lg == "en") g_cfg.language = lg;
            }
            if (const auto* v = cfgObj->Get("avatar_height_px")) g_cfg.avatarHeightPx = static_cast<float>(v->AsNum(g_cfg.avatarHeightPx));
            if (const auto* v = cfgObj->Get("lookahead_sec")) g_cfg.lookaheadSec = static_cast<float>(v->AsNum(g_cfg.lookaheadSec));
            if (const auto* v = cfgObj->Get("warning_cooldown_sec")) g_cfg.warningCooldownSec = static_cast<float>(v->AsNum(g_cfg.warningCooldownSec));
            if (const auto* v = cfgObj->Get("local_gameplay_cues")) g_cfg.localGameplayCues = v->AsBool(g_cfg.localGameplayCues);
            if (const auto* v = cfgObj->Get("local_reaction_bubbles")) g_cfg.localReactionBubbles = v->AsBool(g_cfg.localReactionBubbles);
            if (const auto* v = cfgObj->Get("play_mode")) {
                std::string pm = v->AsStr(g_cfg.playMode);
                if (pm == "companion" || pm == "autopilot") g_cfg.playMode = pm;
            }
            if (const auto* v = cfgObj->Get("autopilot_risk_accepted")) g_cfg.autopilotRiskAccepted = v->AsBool(g_cfg.autopilotRiskAccepted);
            if (const auto* v = cfgObj->Get("autopilot_dynamic_fx")) g_cfg.autopilotDynamicFx = v->AsBool(g_cfg.autopilotDynamicFx);
            if (const auto* v = cfgObj->Get("autopilot_follow_head")) g_cfg.autopilotFollowHead = v->AsBool(g_cfg.autopilotFollowHead);
            if (const auto* v = cfgObj->Get("autopilot_auto_start")) g_cfg.autopilotAutoStart = v->AsBool(g_cfg.autopilotAutoStart);
            LeaveCriticalSection(&g_ioCs);
            Log("WS Bridge cmd set_config applied (mode=%s, risk=%d, autoStart=%d)",
                g_cfg.playMode.c_str(), g_cfg.autopilotRiskAccepted ? 1 : 0, g_cfg.autopilotAutoStart ? 1 : 0);
        }
    } else if (type == "set_script") {
        std::string lvl = root.Get("level") ? root.Get("level")->AsStr() : "";
        int rev = root.Get("revision") ? static_cast<int>(root.Get("revision")->AsNum(1)) : 1;
        bool ready = root.Get("script_ready") ? root.Get("script_ready")->AsBool(true) : true;
        std::string onCrash = root.Get("on_crash") ? root.Get("on_crash")->AsStr("wait") : "wait";
        int maxRevives = root.Get("max_revives") ? static_cast<int>(root.Get("max_revives")->AsNum(0)) : 0;

        std::vector<PlaybookExecStep> parsedSteps;
        const JsonVal* arr = root.Get("steps");
        if (arr && arr->type == JsonVal::JArr) {
            parsedSteps.reserve(arr->arr.size());
            for (const auto& item : arr->arr) {
                if (item.type != JsonVal::JObj) continue;
                const JsonVal* tv = item.Get("time");
                if (!tv || tv->type != JsonVal::JNum) continue;
                std::string act = item.Get("action") ? item.Get("action")->AsStr("tap") : "tap";
                if (act != "tap" && act != "pause" && act != "revive") act = "tap";
                std::string note = item.Get("note") ? item.Get("note")->AsStr() : "";
                float tSec = static_cast<float>(tv->nval);
                if (tSec >= 0.0f) {
                    parsedSteps.push_back({ tSec, std::move(act), std::move(note) });
                }
            }
            std::stable_sort(parsedSteps.begin(), parsedSteps.end(),
                [](const PlaybookExecStep& a, const PlaybookExecStep& b) { return a.timeSec < b.timeSec; });
        }

        EnterCriticalSection(&g_ioCs);
        g_playbookScript.levelKey = lvl;
        g_playbookScript.revision = rev;
        g_playbookScript.ready = ready;
        g_playbookScript.onCrash = onCrash;
        g_playbookScript.maxRevives = maxRevives;
        g_playbookScript.versionSeq = ++g_scriptVersionCounter;
        g_playbookScript.steps = std::move(parsedSteps);
        size_t cnt = g_playbookScript.steps.size();
        LeaveCriticalSection(&g_ioCs);
        Log("WS Bridge cmd set_script level='%s' rev=%d ready=%d steps=%zu",
            lvl.c_str(), rev, ready ? 1 : 0, cnt);
    } else if (type == "exec_control") {
        std::string action = root.Get("action") ? root.Get("action")->AsStr() : "";
        std::string lvl = root.Get("level") ? root.Get("level")->AsStr() : "";
        if (!action.empty()) {
            EnterCriticalSection(&g_ioCs);
            if (g_execControlQueue.size() > 16) g_execControlQueue.pop_front();
            g_execControlQueue.push_back({ action, lvl });
            LeaveCriticalSection(&g_ioCs);
            Log("WS Bridge cmd exec_control action='%s' level='%s'", action.c_str(), lvl.c_str());
        }
    } else if (type == "request_state") {
        EnterCriticalSection(&g_ioCs);
        std::string st = g_currentStateJson;
        if (!st.empty()) g_wsOutQueue.push_back(st);
        LeaveCriticalSection(&g_ioCs);
        if (g_wsSendEvent) SetEvent(g_wsSendEvent);
    } else if (type == "pong") {
        // Heartbeat response; g_wsLastRxMs is refreshed in WsReaderThreadProc
    } else if (type == "bye") {
        InterlockedExchange(&g_wsGracefulBye, 1);
        if (g_wsLostEvent) SetEvent(g_wsLostEvent);
        Log("WS Bridge cmd bye received -> peer shutting down");
    }
}

bool IsPeerProcessDead(DWORD pid) {
    if (pid == 0) return false;
    HANDLE hProc = OpenProcess(SYNCHRONIZE | PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (!hProc) {
        return GetLastError() == ERROR_INVALID_PARAMETER;
    }
    DWORD exitCode = STILL_ACTIVE;
    BOOL gotCode = GetExitCodeProcess(hProc, &exitCode);
    bool exited = (WaitForSingleObject(hProc, 0) == WAIT_OBJECT_0) || (gotCode && exitCode != STILL_ACTIVE);
    CloseHandle(hProc);
    return exited;
}

DWORD WINAPI WsReaderThreadProc(LPVOID param) {
    HINTERNET hWs = reinterpret_cast<HINTERNET>(param);
    std::string rxAccum;
    while (InterlockedCompareExchange(&g_shuttingDown, 0, 0) == 0) {
        char buf[4096];
        DWORD bytesRead = 0;
        WINHTTP_WEB_SOCKET_BUFFER_TYPE btype{};
        DWORD rxErr = WinHttpWebSocketReceive(hWs, buf, sizeof(buf), &bytesRead, &btype);
        if (rxErr != NO_ERROR || btype == WINHTTP_WEB_SOCKET_CLOSE_BUFFER_TYPE) {
            break;
        }
        rxAccum.append(buf, bytesRead);
        if (btype == WINHTTP_WEB_SOCKET_UTF8_MESSAGE_BUFFER_TYPE) {
            InterlockedExchange64(&g_wsLastRxMs, static_cast<LONGLONG>(GetTickCount64()));
            HandleRemoteCommand(rxAccum);
            rxAccum.clear();
        } else if (btype == WINHTTP_WEB_SOCKET_UTF8_FRAGMENT_BUFFER_TYPE) {
            if (rxAccum.size() > 524288) rxAccum.clear();
        }
    }
    if (g_wsLostEvent) SetEvent(g_wsLostEvent);
    return 0;
}

std::string ReadDiscoveryBridgeFile(int& outPort, std::string& outToken, DWORD& outHostPid) {
    outHostPid = 0;
    char localApp[MAX_PATH] = {};
    DWORD len = GetEnvironmentVariableA("LOCALAPPDATA", localApp, MAX_PATH);
    if (len == 0 || len >= MAX_PATH) return {};
    EnterCriticalSection(&g_ioCs);
    std::string fname = g_cfg.bridgeDiscoveryName;
    bool wsOn = g_cfg.wsBridgeEnabled;
    LeaveCriticalSection(&g_ioCs);
    if (!wsOn || fname.empty()) return {};

    std::string p = std::string(localApp) + "\\Coopanion\\" + fname;
    std::string txt;
    if (!ReadFileText(p, txt)) return {};
    JsonVal root;
    if (!ParseJson(txt, root) || root.type != JsonVal::JObj) return {};
    const JsonVal* portV = root.Get("port");
    if (!portV || portV->type != JsonVal::JNum) return {};
    outPort = static_cast<int>(portV->nval);
    outToken = root.Get("token") ? root.Get("token")->AsStr() : "";
    if (const JsonVal* pidV = root.Get("pid")) {
        if (pidV->type == JsonVal::JNum && pidV->nval > 0) {
            outHostPid = static_cast<DWORD>(pidV->nval);
        }
    }
    return p;
}

DWORD WINAPI WsBridgeThreadProc(LPVOID) {
    while (InterlockedCompareExchange(&g_shuttingDown, 0, 0) == 0) {
        int port = 0;
        std::string token;
        DWORD hostPid = 0;
        if (ReadDiscoveryBridgeFile(port, token, hostPid).empty() || port <= 0 || IsPeerProcessDead(hostPid)) {
            for (int i = 0; i < 20 && InterlockedCompareExchange(&g_shuttingDown, 0, 0) == 0; ++i) Sleep(100);
            continue;
        }

        HINTERNET hSession = WinHttpOpen(L"DancingLineCompanion/0.5.1", WINHTTP_ACCESS_TYPE_NO_PROXY,
                                         WINHTTP_NO_PROXY_NAME, WINHTTP_NO_PROXY_BYPASS, 0);
        if (!hSession) { Sleep(2000); continue; }
        // Receive timeout 0 = infinite so WinHttpWebSocketReceive stays healthy cleanly on reader thread
        WinHttpSetTimeouts(hSession, 2000, 2000, 2000, 0);

        HINTERNET hConn = WinHttpConnect(hSession, L"127.0.0.1", static_cast<INTERNET_PORT>(port), 0);
        if (!hConn) { WinHttpCloseHandle(hSession); Sleep(2000); continue; }

        std::wstring pathW = L"/bridge";
        if (!token.empty()) {
            int wlen = MultiByteToWideChar(CP_UTF8, 0, token.c_str(), -1, nullptr, 0);
            if (wlen > 0) {
                std::wstring wt(wlen - 1, L'\0');
                MultiByteToWideChar(CP_UTF8, 0, token.c_str(), -1, &wt[0], wlen);
                pathW += L"?token=" + wt;
            }
        }

        HINTERNET hReq = WinHttpOpenRequest(hConn, L"GET", pathW.c_str(), nullptr,
                                            WINHTTP_NO_REFERER, WINHTTP_DEFAULT_ACCEPT_TYPES, 0);
        BOOL ok = FALSE;
        if (hReq) {
            WinHttpSetOption(hReq, WINHTTP_OPTION_UPGRADE_TO_WEB_SOCKET, nullptr, 0);
            ok = WinHttpSendRequest(hReq, WINHTTP_NO_ADDITIONAL_HEADERS, 0, WINHTTP_NO_REQUEST_DATA, 0, 0, 0) &&
                 WinHttpReceiveResponse(hReq, nullptr);
        }
        HINTERNET hWs = ok ? WinHttpWebSocketCompleteUpgrade(hReq, 0) : nullptr;
        if (hReq) WinHttpCloseHandle(hReq);

        if (!hWs) {
            WinHttpCloseHandle(hConn);
            WinHttpCloseHandle(hSession);
            for (int i = 0; i < 20 && InterlockedCompareExchange(&g_shuttingDown, 0, 0) == 0; ++i) Sleep(100);
            continue;
        }

        InterlockedExchange(&g_wsGracefulBye, 0);
        InterlockedExchange64(&g_wsLastDisconnectedMs, 0);
        ULONGLONG connNow = GetTickCount64();
        InterlockedExchange64(&g_wsLastRxMs, static_cast<LONGLONG>(connNow));
        InterlockedExchange(&g_wsEverConnected, 1);
        if (g_wsLostEvent) ResetEvent(g_wsLostEvent);
        InterlockedExchange(&g_wsConnected, 1);
        Log("WS Bridge connected to 127.0.0.1:%d (hostPid=%lu)", port, static_cast<unsigned long>(hostPid));

        HANDLE hReader = CreateThread(nullptr, 0, WsReaderThreadProc, hWs, 0, nullptr);
        std::string hello = u8"{\"type\":\"hello\",\"game\":\"dancing-line\",\"version\":\"0.5.1\",\"author\":\"云纪\",\"language\":\""
            + std::string(GetResolvedLanguage()) + "\"}";
        WinHttpWebSocketSend(hWs, WINHTTP_WEB_SOCKET_UTF8_MESSAGE_BUFFER_TYPE,
                             const_cast<char*>(hello.data()), static_cast<DWORD>(hello.size()));

        EnterCriticalSection(&g_ioCs);
        std::string initState = g_currentStateJson;
        std::string initCatalog = g_levelCatalogJson;
        g_lastSentStateJson = initState;
        LeaveCriticalSection(&g_ioCs);
        if (!initState.empty()) {
            WinHttpWebSocketSend(hWs, WINHTTP_WEB_SOCKET_UTF8_MESSAGE_BUFFER_TYPE,
                                 const_cast<char*>(initState.data()), static_cast<DWORD>(initState.size()));
        }
        if (!initCatalog.empty()) {
            WinHttpWebSocketSend(hWs, WINHTTP_WEB_SOCKET_UTF8_MESSAGE_BUFFER_TYPE,
                                 const_cast<char*>(initCatalog.data()), static_cast<DWORD>(initCatalog.size()));
        }

        ULONGLONG lastPingSentMs = connNow;
        while (InterlockedCompareExchange(&g_shuttingDown, 0, 0) == 0) {
            if (hReader && WaitForSingleObject(hReader, 0) == WAIT_OBJECT_0) {
                break;
            }
            if (InterlockedCompareExchange(&g_wsGracefulBye, 0, 0) == 1) {
                break;
            }
            if (hostPid > 0 && IsPeerProcessDead(hostPid)) {
                Log("WS Bridge host pid=%lu exited -> closing link", static_cast<unsigned long>(hostPid));
                break;
            }
            ULONGLONG nowMs = GetTickCount64();
            LONGLONG rxMs = InterlockedCompareExchange64(&g_wsLastRxMs, 0, 0);
            if (rxMs > 0 && nowMs >= static_cast<ULONGLONG>(rxMs) &&
                (nowMs - static_cast<ULONGLONG>(rxMs)) > 10000ULL) {
                Log("WS Bridge heartbeat timeout (>10s without pong/frame)");
                break;
            }
            for (;;) {
                std::string outMsg;
                EnterCriticalSection(&g_ioCs);
                if (!g_wsOutQueue.empty()) {
                    outMsg = std::move(g_wsOutQueue.front());
                    g_wsOutQueue.pop_front();
                }
                LeaveCriticalSection(&g_ioCs);
                if (outMsg.empty()) break;
                DWORD err = WinHttpWebSocketSend(hWs, WINHTTP_WEB_SOCKET_UTF8_MESSAGE_BUFFER_TYPE,
                                                 const_cast<char*>(outMsg.data()), static_cast<DWORD>(outMsg.size()));
                if (err != NO_ERROR) {
                    Log("WS Bridge send error %lu", err);
                    goto ws_reconnect;
                }
            }
            if (nowMs - lastPingSentMs >= 3000ULL) {
                lastPingSentMs = nowMs;
                const char pingFrame[] = "{\"type\":\"ping\"}";
                DWORD err = WinHttpWebSocketSend(hWs, WINHTTP_WEB_SOCKET_UTF8_MESSAGE_BUFFER_TYPE,
                                                 const_cast<char*>(pingFrame), sizeof(pingFrame) - 1);
                if (err != NO_ERROR) {
                    Log("WS Bridge ping send error %lu", err);
                    goto ws_reconnect;
                }
            }
            HANDLE waits[3] = { g_wsStopEvent, g_wsSendEvent, g_wsLostEvent };
            DWORD waitRes = WaitForMultipleObjects(3, waits, FALSE, 500);
            if (waitRes == WAIT_OBJECT_0) break;
        }

    ws_reconnect:
        InterlockedExchange(&g_wsConnected, 0);
        InterlockedExchange64(&g_wsLastDisconnectedMs, static_cast<LONGLONG>(GetTickCount64()));
        Log("WS Bridge disconnected");
        WinHttpWebSocketClose(hWs, WINHTTP_WEB_SOCKET_SUCCESS_CLOSE_STATUS, nullptr, 0);
        WinHttpCloseHandle(hWs);
        if (hReader) {
            WaitForSingleObject(hReader, 800);
            CloseHandle(hReader);
        }
        WinHttpCloseHandle(hConn);
        WinHttpCloseHandle(hSession);
        for (int i = 0; i < 20 && InterlockedCompareExchange(&g_shuttingDown, 0, 0) == 0; ++i) Sleep(100);
    }
    return 0;
}

} // namespace

void InitBridgeIO() {
    InitializeCriticalSection(&g_ioCs);
    g_ioInit = true;
    InterlockedExchange64(&g_ioInitMs, static_cast<LONGLONG>(GetTickCount64()));
    InitBuiltInFallbackLines();

    g_wsSendEvent = CreateEventA(nullptr, FALSE, FALSE, nullptr);
    g_wsStopEvent = CreateEventA(nullptr, TRUE, FALSE, nullptr);
    g_wsLostEvent = CreateEventA(nullptr, FALSE, FALSE, nullptr);

    std::string eventsPath = GetCompanionDir() + "\\events.jsonl";
    g_eventsFile = _fsopen(eventsPath.c_str(), "w", _SH_DENYNO);

    LoadConfigFile();
    LoadLinesFile();
    Log(u8"[dl_companion] BridgeIO initialized (v0.5.1, author=云纪, lang=%s)", GetResolvedLanguage().c_str());

    g_wsThread = CreateThread(nullptr, 0, WsBridgeThreadProc, nullptr, 0, nullptr);
}

void ShutdownBridgeIO() {
    InterlockedExchange(&g_shuttingDown, 1);
    if (g_wsStopEvent) SetEvent(g_wsStopEvent);
    if (g_wsLostEvent) SetEvent(g_wsLostEvent);
    if (g_wsThread) {
        WaitForSingleObject(g_wsThread, 1500);
        CloseHandle(g_wsThread);
        g_wsThread = nullptr;
    }
    if (g_wsSendEvent) { CloseHandle(g_wsSendEvent); g_wsSendEvent = nullptr; }
    if (g_wsStopEvent) { CloseHandle(g_wsStopEvent); g_wsStopEvent = nullptr; }
    if (g_wsLostEvent) { CloseHandle(g_wsLostEvent); g_wsLostEvent = nullptr; }
    if (g_ioInit) {
        EnterCriticalSection(&g_ioCs);
        if (g_eventsFile) { fclose(g_eventsFile); g_eventsFile = nullptr; }
        LeaveCriticalSection(&g_ioCs);
        DeleteCriticalSection(&g_ioCs);
        g_ioInit = false;
    }
}

void PollReloadConfigs() {
    ULONGLONG now = GetTickCount64();
    if (now - g_lastReloadCheckMs < 1500) return;
    g_lastReloadCheckMs = now;
    LoadConfigFile();
    LoadLinesFile();
}

const CompanionConfig& GetConfig() {
    return g_cfg;
}

std::string GetResolvedLanguage() {
    if (g_cfg.language == "en" || g_cfg.language == "zh") {
        return g_cfg.language;
    }
    LANGID lang = GetUserDefaultUILanguage();
    return PRIMARYLANGID(lang) != LANG_CHINESE ? "en" : "zh";
}

bool IsEnglish() {
    return GetResolvedLanguage() == "en";
}

namespace {
void WriteConfigSnapshotToDisk(const CompanionConfig& snap) {
    std::string cfgPath = GetCompanionDir() + "\\config.json";
    FILE* f = _fsopen(cfgPath.c_str(), "w", _SH_DENYNO);
    if (!f) return;
    fprintf(f, u8"{\n  \"author\": \"云纪\",\n  \"language\": \"%s\",\n",
        (g_cfg.language == "en" || g_cfg.language == "zh") ? g_cfg.language.c_str() : "auto");
    fprintf(f,
        "  \"enabled\": %s,\n"
        "  \"display_mode\": \"%s\",\n"
        "  \"companion_sprite\": \"%s\",\n"
        "  \"expressions_dir\": \"%s\",\n"
        "  \"avatar_height_px\": %.1f,\n"
        "  \"idle_x_norm\": %.4f,\n"
        "  \"idle_y_norm\": %.4f,\n"
        "  \"click_bounce_px\": %.1f,\n"
        "  \"offset_behind_px\": %.1f,\n"
        "  \"offset_side_px\": %.1f,\n"
        "  \"lookahead_sec\": %.2f,\n"
        "  \"burst_min_clicks\": %d,\n"
        "  \"burst_window_sec\": %.2f,\n"
        "  \"straight_min_sec\": %.2f,\n"
        "  \"bubble_duration_sec\": %.2f,\n"
        "  \"warning_cooldown_sec\": %.2f,\n"
        "  \"local_gameplay_cues\": %s,\n"
        "  \"local_reaction_bubbles\": %s,\n"
        "  \"play_mode\": \"%s\",\n"
        "  \"autopilot_risk_accepted\": %s,\n"
        "  \"autopilot_dynamic_fx\": %s,\n"
        "  \"autopilot_follow_head\": %s,\n"
        "  \"autopilot_auto_start\": %s,\n"
        "  \"ws_bridge_enabled\": %s,\n"
        "  \"bridge_discovery_name\": \"%s\"\n"
        "}\n",
        snap.enabled ? "true" : "false",
        JsonEscape(snap.displayMode).c_str(),
        JsonEscape(snap.spriteRelPath).c_str(),
        JsonEscape(snap.expressionsRelDir).c_str(),
        snap.avatarHeightPx,
        snap.idleXNorm,
        snap.idleYNorm,
        snap.clickBouncePx,
        snap.offsetBehindPx,
        snap.offsetSidePx,
        snap.lookaheadSec,
        snap.burstMinClicks,
        snap.burstWindowSec,
        snap.straightMinSec,
        snap.bubbleDurationSec,
        snap.warningCooldownSec,
        snap.localGameplayCues ? "true" : "false",
        snap.localReactionBubbles ? "true" : "false",
        JsonEscape(snap.playMode).c_str(),
        snap.autopilotRiskAccepted ? "true" : "false",
        snap.autopilotDynamicFx ? "true" : "false",
        snap.autopilotFollowHead ? "true" : "false",
        snap.autopilotAutoStart ? "true" : "false",
        snap.wsBridgeEnabled ? "true" : "false",
        JsonEscape(snap.bridgeDiscoveryName).c_str());
    fclose(f);
    GetFileWriteTime64(cfgPath, g_cfgWriteTime);
}
} // namespace

void UpdateAndSaveLayoutConfig(float idleXNorm, float idleYNorm, float avatarHeightPx) {
    if (!g_ioInit) return;
    EnterCriticalSection(&g_ioCs);
    g_cfg.idleXNorm = idleXNorm;
    g_cfg.idleYNorm = idleYNorm;
    g_cfg.avatarHeightPx = avatarHeightPx;
    CompanionConfig snap = g_cfg;
    LeaveCriticalSection(&g_ioCs);

    WriteConfigSnapshotToDisk(snap);
    Log("bridge_io: saved layout config (x=%.3f, y=%.3f, height=%.0f)", snap.idleXNorm, snap.idleYNorm, snap.avatarHeightPx);
}

void UpdateAndSavePlayModeConfig(const std::string& playMode, bool riskAccepted) {
    if (!g_ioInit) return;
    EnterCriticalSection(&g_ioCs);
    if (playMode == "companion" || playMode == "autopilot") {
        g_cfg.playMode = playMode;
    }
    g_cfg.autopilotRiskAccepted = riskAccepted;
    CompanionConfig snap = g_cfg;
    LeaveCriticalSection(&g_ioCs);

    WriteConfigSnapshotToDisk(snap);
    Log("bridge_io: saved play_mode=%s (riskAccepted=%d)", snap.playMode.c_str(), snap.autopilotRiskAccepted ? 1 : 0);
}

std::string ResolveCompanionAssetPath(const std::string& relOrAbs) {
    if (relOrAbs.size() >= 2 && (relOrAbs[1] == ':' || (relOrAbs[0] == '\\' && relOrAbs[1] == '\\'))) {
        return relOrAbs;
    }
    return GetGameDir() + "\\" + relOrAbs;
}

std::string PickRandomLine(const std::string& slotKey, const std::vector<std::string>& vec) {
    if (vec.empty()) return {};
    if (vec.size() == 1) {
        g_lastPickedLine[slotKey] = vec[0];
        return vec[0];
    }
    const auto itLast = g_lastPickedLine.find(slotKey);
    const std::string& prev = (itLast != g_lastPickedLine.end()) ? itLast->second : std::string();
    std::uniform_int_distribution<size_t> dist(0, vec.size() - 1);
    size_t pick = dist(g_lineRng);
    if (vec[pick] == prev) {
        size_t offset = 1 + (dist(g_lineRng) % (vec.size() - 1));
        pick = (pick + offset) % vec.size();
    }
    g_lastPickedLine[slotKey] = vec[pick];
    return vec[pick];
}

std::string PickLine(const std::string& levelKey, const std::string& levelTitle,
                     const std::string& category, const TemplateVars& vars, bool isAutopilot) {
    if (!g_ioInit) return {};
    std::string chosen;
    EnterCriticalSection(&g_ioCs);
    const bool useEnFallback = !g_linesOverriddenFromFileOrWs && IsEnglish();
    if (category == "greeting") {
        const auto& greetBank = (useEnFallback && !g_greetingsEn.empty()) ? g_greetingsEn : g_greetings;
        chosen = PickRandomLine("greeting", greetBank);
    } else if (isAutopilot) {
        const auto& apBank = useEnFallback ? g_builtinAutopilotFallbackEn : g_autopilotLines;
        const std::vector<std::string>* vec = SelectCategoryVec(apBank, category);
        if (vec && !vec->empty()) {
            chosen = PickRandomLine("ap:" + levelKey + ":" + category, *vec);
        }
    } else {
        const std::vector<std::string>* vec = nullptr;
        auto tryKey = [&](const std::string& k) {
            if (k.empty() || vec) return;
            auto it = g_levelLines.find(k);
            if (it != g_levelLines.end()) vec = SelectCategoryVec(it->second, category);
        };
        tryKey(levelKey);
        tryKey(levelTitle);
        if (!vec) {
            const auto& defBank = useEnFallback ? g_defaultLinesEn : g_defaultLines;
            vec = SelectCategoryVec(defBank, category);
        }
        if (vec && !vec->empty()) {
            chosen = PickRandomLine(levelKey + ":" + category, *vec);
        }
    }
    LeaveCriticalSection(&g_ioCs);
    if (chosen.empty()) return {};
    return SubstituteVars(std::move(chosen), vars);
}

std::vector<PercentCue> GetLevelPercentCues(const std::string& levelKey, const std::string& levelTitle) {
    std::vector<PercentCue> out;
    if (!g_ioInit) return out;
    EnterCriticalSection(&g_ioCs);
    auto appendFrom = [&](const std::string& k) {
        if (k.empty()) return;
        auto it = g_levelLines.find(k);
        if (it != g_levelLines.end()) {
            out.insert(out.end(), it->second.percents.begin(), it->second.percents.end());
        }
    };
    appendFrom(levelKey);
    if (levelTitle != levelKey) appendFrom(levelTitle);
    LeaveCriticalSection(&g_ioCs);
    return out;
}

void QueueSpeech(const std::string& text, float durationSec, const std::string& source, const std::string& mood) {
    if (!g_ioInit || text.empty()) return;
    EnterCriticalSection(&g_ioCs);
    float d = (durationSec > 0.f) ? durationSec : g_cfg.bubbleDurationSec;
    if (g_speechQueue.size() > 8) g_speechQueue.pop_front();
    g_speechQueue.push_back({ text, d, source, mood });
    LeaveCriticalSection(&g_ioCs);
}

bool PopSpeech(SpeechRequest& out) {
    if (!g_ioInit) return false;
    bool ok = false;
    EnterCriticalSection(&g_ioCs);
    if (!g_speechQueue.empty()) {
        out = std::move(g_speechQueue.front());
        g_speechQueue.pop_front();
        ok = true;
    }
    LeaveCriticalSection(&g_ioCs);
    return ok;
}

void EmitKeyEvent(const std::string& type, const std::string& jsonFieldsFragment) {
    if (!g_ioInit) return;
    EnterCriticalSection(&g_ioCs);
    uint64_t seq = ++g_eventSeq;
    uint64_t ts = GetEpochMs();
    std::string line = "{\"ts\":" + std::to_string(ts) +
                       ",\"seq\":" + std::to_string(seq) +
                       ",\"type\":\"" + JsonEscape(type) + "\"";
    if (!jsonFieldsFragment.empty()) {
        line += "," + jsonFieldsFragment;
    }
    line += "}";
    if (g_eventsFile) {
        fprintf(g_eventsFile, "%s\n", line.c_str());
        fflush(g_eventsFile);
    }
    if (g_cfg.wsBridgeEnabled) {
        if (g_wsOutQueue.size() > 128) g_wsOutQueue.pop_front();
        g_wsOutQueue.push_back(line);
    }
    LeaveCriticalSection(&g_ioCs);
    if (g_wsSendEvent && InterlockedCompareExchange(&g_wsConnected, 0, 0) == 1) {
        SetEvent(g_wsSendEvent);
    }
    Log("KEY EVENT: %s", line.c_str());
}

void SetCurrentStateJson(const std::string& stateJson) {
    if (!g_ioInit || stateJson.empty()) return;
    bool shouldWake = false;
    EnterCriticalSection(&g_ioCs);
    g_currentStateJson = stateJson;
    if (g_cfg.wsBridgeEnabled && InterlockedCompareExchange(&g_wsConnected, 0, 0) == 1 && stateJson != g_lastSentStateJson) {
        for (auto it = g_wsOutQueue.begin(); it != g_wsOutQueue.end();) {
            if (it->rfind("{\"type\":\"state\"", 0) == 0) {
                it = g_wsOutQueue.erase(it);
            } else {
                ++it;
            }
        }
        g_wsOutQueue.push_back(stateJson);
        g_lastSentStateJson = stateJson;
        shouldWake = true;
    }
    LeaveCriticalSection(&g_ioCs);
    if (shouldWake && g_wsSendEvent) {
        SetEvent(g_wsSendEvent);
    }
}

void SetLevelCatalogJson(const std::string& catalogJson, bool pushNow) {
    if (!g_ioInit || catalogJson.empty()) return;
    bool shouldWake = false;
    EnterCriticalSection(&g_ioCs);
    bool changed = (catalogJson != g_levelCatalogJson);
    g_levelCatalogJson = catalogJson;
    if (pushNow && changed && g_cfg.wsBridgeEnabled && InterlockedCompareExchange(&g_wsConnected, 0, 0) == 1) {
        for (auto it = g_wsOutQueue.begin(); it != g_wsOutQueue.end();) {
            if (it->rfind("{\"type\":\"level.catalog\"", 0) == 0) {
                it = g_wsOutQueue.erase(it);
            } else {
                ++it;
            }
        }
        g_wsOutQueue.push_back(catalogJson);
        shouldWake = true;
    }
    LeaveCriticalSection(&g_ioCs);
    if (shouldWake && g_wsSendEvent) {
        SetEvent(g_wsSendEvent);
    }
}

bool IsWsBridgeConnected() {
    return InterlockedCompareExchange(&g_wsConnected, 0, 0) == 1;
}

bool ShouldFallbackAutopilotToCompanion(uint64_t disconnectGraceMs, uint64_t bootGraceMs) {
    if (!g_ioInit) return false;
    if (IsWsBridgeConnected()) return false;
    if (InterlockedCompareExchange(&g_wsGracefulBye, 0, 0) == 1) return true;
    ULONGLONG now = GetTickCount64();
    if (InterlockedCompareExchange(&g_wsEverConnected, 0, 0) == 1) {
        LONGLONG discMs = InterlockedCompareExchange64(&g_wsLastDisconnectedMs, 0, 0);
        return discMs > 0 && now >= static_cast<ULONGLONG>(discMs) &&
               (now - static_cast<ULONGLONG>(discMs)) >= disconnectGraceMs;
    }
    LONGLONG initMs = InterlockedCompareExchange64(&g_ioInitMs, 0, 0);
    return initMs > 0 && now >= static_cast<ULONGLONG>(initMs) &&
           (now - static_cast<ULONGLONG>(initMs)) >= bootGraceMs;
}

void ClearPlaybookScript(const std::string& levelKey) {
    if (!g_ioInit) return;
    EnterCriticalSection(&g_ioCs);
    if (levelKey.empty() || g_playbookScript.levelKey == levelKey) {
        g_playbookScript.levelKey.clear();
        g_playbookScript.revision = 0;
        g_playbookScript.ready = false;
        g_playbookScript.onCrash = "wait";
        g_playbookScript.maxRevives = 0;
        g_playbookScript.steps.clear();
        g_playbookScript.versionSeq = ++g_scriptVersionCounter;
    }
    LeaveCriticalSection(&g_ioCs);
}

bool CopyPlaybookScriptSnapshot(const std::string& levelKey, PlaybookScriptState& out) {
    if (!g_ioInit) return false;
    bool ok = false;
    EnterCriticalSection(&g_ioCs);
    if (g_playbookScript.ready && !levelKey.empty() && g_playbookScript.levelKey == levelKey) {
        out = g_playbookScript;
        ok = true;
    }
    LeaveCriticalSection(&g_ioCs);
    return ok;
}

bool PopExecControl(ExecControlCmd& out) {
    if (!g_ioInit) return false;
    bool ok = false;
    EnterCriticalSection(&g_ioCs);
    if (!g_execControlQueue.empty()) {
        out = std::move(g_execControlQueue.front());
        g_execControlQueue.pop_front();
        ok = true;
    }
    LeaveCriticalSection(&g_ioCs);
    return ok;
}

std::string JsonEscape(const std::string& s) {
    std::string out;
    out.reserve(s.size() + 8);
    for (unsigned char c : s) {
        switch (c) {
            case '"': out += "\\\""; break;
            case '\\': out += "\\\\"; break;
            case '\b': out += "\\b"; break;
            case '\f': out += "\\f"; break;
            case '\n': out += "\\n"; break;
            case '\r': out += "\\r"; break;
            case '\t': out += "\\t"; break;
            default:
                if (c < 0x20) {
                    char buf[8];
                    snprintf(buf, sizeof(buf), "\\u%04x", c);
                    out += buf;
                } else {
                    out.push_back(static_cast<char>(c));
                }
                break;
        }
    }
    return out;
}

} // namespace dlcomp
