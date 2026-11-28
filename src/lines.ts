import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import type {
  BuiltinLinePresetId,
  CustomLinePreset,
  LevelHistoryStats,
  LevelLineSet,
  LineBank,
  LinePresetEntry,
  LinePresetId,
  PercentCue,
} from './protocol.ts';

export interface PresetMeta extends LinePresetEntry {
  id: BuiltinLinePresetId | (string & {});
  nameEn: string;
  descEn: string;
}

export const LINE_PRESET_LIST: readonly PresetMeta[] = [
  {
    id: 'companion_neutral',
    name: '元气伴侣（默认中文）',
    desc: '活泼陪伴风，多句随机抽取、节拍预警与关卡节点全覆盖（适配任意立绘）',
    nameEn: 'Vivid Companion (ZH)',
    descEn: 'Lively Chinese preset with multi-line pools for bursts, diamonds, crowns & crashes.',
    builtin: true,
  },
  {
    id: 'companion_en',
    name: '英文伴侣（Vivid EN）',
    desc: '全英文自然陪伴风台词池（覆盖陪玩预警、收集欢呼与实验性代打）',
    nameEn: 'Vivid Companion (EN · Default)',
    descEn: 'Lively English preset with varied cue pools for Companion & experimental Autopilot.',
    builtin: true,
  },
  {
    id: 'coach',
    name: '节奏教练',
    desc: '干练拍点指引：专注连点时机、钻石命中与失误复盘',
    nameEn: 'Rhythm Coach (ZH)',
    descEn: 'Focused rhythm & timing coaching lines in Chinese.',
    builtin: true,
  },
  {
    id: 'chill',
    name: '佛系陪听',
    desc: '舒缓鼓励向，淡化紧迫感，重在顺着音乐享受节奏',
    nameEn: 'Chill Listener (ZH)',
    descEn: 'Relaxed, encouraging low-pressure lines in Chinese.',
    builtin: true,
  },
  {
    id: 'minimal',
    name: '极简提示',
    desc: '仅保留连点预警与皇冠关键提示，其余保持低干扰',
    nameEn: 'Minimal Cues (ZH)',
    descEn: 'Key burst warnings & crown alerts only.',
    builtin: true,
  },
  {
    id: 'silent',
    name: '纯静默',
    desc: '清空所有本地预设气泡，仅在桌宠通关/退回选关及 dl_say 时发言',
    nameEn: 'Silent (No Local Bubbles)',
    descEn: 'Disables local preset bubbles; only pet recaps & dl_say remain.',
    builtin: true,
  },
];

const BUILTIN_PRESET_IDS = new Set<string>(LINE_PRESET_LIST.map((p) => p.id));

const COMPANION_NEUTRAL_PRESET: LineBank = {
  default: {
    greeting: [
      '伴侣已就位！今天准备跟着哪首曲子出发？',
      '随时可以开跑，我在角落陪你听节拍！',
      '角落陪玩模式启动完毕，挑首喜欢的歌吧～',
      '耳朵已经竖起来啦，今天也要稳稳冲线！',
      '状态满格！点进任意关卡，咱们随时发车～',
    ],
    level_start: [
      '音乐响起啦！我在旁边陪着你，第一拍稳住～',
      '深呼吸跟准前奏，准备踩下第一声节拍！',
      '出发咯！别紧张，让手感和耳朵一起带路～',
      '曲子开播啦，前面弯道咱们一拍一拍稳稳过！',
      '准备就绪！先跟着主旋律找手感就好～',
    ],
    upcoming_burst: [
      '前方高能连点！集中注意力别抢拍！',
      '前面鼓点变密啦，手指准备连拍～',
      '连续急弯预警！跟着节奏哒哒哒！',
      '密拍段快到眼前了，指尖轻点别慌张！',
      '接下来是一串快节奏转弯，听准重音稳住！',
      '连击区间警告！深呼吸，保持手指节奏稳定！',
    ],
    long_straight: [
      '前方长直道，先喘口气别乱按哦～',
      '长直道摸鱼时间～听听音乐放松下手指～',
      '进入长直线过渡段，顺着旋律稳稳滑行～',
      '前面直道超宽敞，趁机调整一下呼吸节奏吧！',
      '主线一片坦途，把手从屏幕上稍微松开歇半拍～',
    ],
    diamond_collected: [
      '漂亮！第 {diamonds} 颗钻石稳稳拿下！',
      '路线卡得真准，钻石顺手收入囊中（{diamonds} 颗）～',
      '叮咚！{percent}% 进账一颗亮晶晶！',
      '太丝滑了，这颗小钻石稳稳落袋！',
      '走位刚好擦着中心线咬住，钻石 +{diamonds}！',
      '手感火热！这颗钻石轻松揣进兜里～',
    ],
    diamond_missed: [
      '哎呀，{percent}% 那颗小钻石擦肩而过啦～',
      '前面错过一颗钻石！没事，先把路线摸熟～',
      '差一点点就够着这颗钻啦，下趟贴近切线再拿！',
      '小钻溜走一颗别放在心上，后面主线更重要～',
      '这颗钻石只差半拍身位，下轮一定稳稳捞走！',
      '先保节奏稳稳往前冲，这颗钻咱们下把补齐～',
    ],
    crown_collected: [
      '皇冠到手（{crowns}/3）！！这把节奏超稳！',
      '哇塞，第 {crowns} 颗皇冠直接拿下！！',
      '叮～王者加冕！{crowns}/3 皇冠亮闪闪入袋！',
      '这路线太帅了，稳稳抱走第 {crowns} 颗皇冠～',
      '进度 {percent}% 就收下第 {crowns} 颗皇冠，手感爆棚！',
      '精彩！第 {crowns} 颗皇冠稳稳落位，继续冲终点！',
    ],
    crash: [
      '哎呀，在 {percent}%（{time}s）不小心失误了！再来一把？',
      '差一点点！记住 {percent}% 这里的拍点，下把稳过～',
      '停在 {percent}% 啦，刚才手感其实很接近了，继续冲！',
      '记下 {percent}% 这个拐角节奏，深呼吸一下再试一局！',
      '在 {percent}% 稍微偏了一步，调整下入弯时机吧～',
      '没事没事！刚过 {time}s 的段落已经摸清了，再战！',
    ],
  },
  autopilot: {
    level_start: [
      '方向盘交给我啦！系好安全带，看我带头冲线～',
      '通关秘籍已载入！竖起耳朵听拍点，这把我来跑！',
      '接管成功！顺着引导线和节拍出发咯～',
      '交给我吧！全神贯注读谱中，目标完美通关！',
      '发车！看看这版秘籍能不能一命抱走满钻满冠～',
    ],
    upcoming_burst: [
      '前方高能连点段，看我连续过弯别眨眼！',
      '鼓点密起来了！看我哒哒哒一串飘过去～',
      '快节奏急弯来啦，指尖雷达全功率运转中！',
      '进入密拍连点区间，稳住节奏精确切线～',
      '连续转角警告！按秘籍拍点一气呵成冲过去！',
    ],
    long_straight: [
      '大直道巡航模式启动～顺便打个气加个油～',
      '前面直道宽敞，我先顺风漂移歇口气呀～',
      '进入长直道滑行，稳稳盯着下一个拐点倒计时！',
      '超长直道稳如泰山，偷偷享受一小段主旋律～',
      '前方安全直道，趁现在把镜头感抓稳！',
    ],
    diamond_collected: [
      '这颗钻石我顺手捞走啦！（第 {diamonds} 颗）',
      '走位还行嘛，第 {diamonds} 颗钻石稳稳到手～',
      '叮咚！{percent}% 准时咬住这颗钻石（{diamonds} 颗）！',
      '擦着引导线中心穿过去，钻石 +{diamonds}～',
      '稳准狠！第 {diamonds} 颗钻石完美入袋！',
      '一颗不落！{percent}% 顺利收下这枚亮晶晶～',
    ],
    diamond_missed: [
      '唔，{percent}% 这颗小钻慢半拍没够着，小迷糊了一下～',
      '糟，{percent}% 那颗小钻擦边溜走了！下轮微调秘籍补回来～',
      '咦？只差一丁点没吸到这颗钻石，待会儿看看偏移点！',
      '这颗钻差半格身位溜走啦，先保主线继续往后探路～',
      '{percent}% 漏了一颗钻，等会儿复盘一下这步时序！',
    ],
    crown_collected: [
      '皇冠到手（{crowns}/3）！看我这波代跑帅不帅！',
      '叮！第 {crowns} 颗皇冠我亲自拿下啦～',
      '{percent}% 皇冠稳稳入怀！（{crowns}/3）秘籍路线超稳！',
      '漂亮切线！第 {crowns} 颗皇冠收入囊中～',
      '又拿一颗皇冠（{crowns}/3）！离完美满星更近一步～',
      '稳稳拿捏第 {crowns} 颗皇冠！冲呀冲呀～',
    ],
    crash: [
      '唔啊——在 {percent}%（{time}s）翻车了！我回头看下哪里开始偏航～',
      '哎哟我在 {percent}% 没拐过弯！记下来微调秘籍去～',
      '停在 {percent}% 啦，马上对照引导线偏差修一版新秘籍！',
      '差一步就稳住了！{percent}% 这段节奏我来复盘修正～',
      '唔，{time}s（{percent}%）碰壁了，看看首偏步骤在哪改一改！',
      '小失误！已记下 {percent}% 现场坐标，立刻复盘调整拍点！',
    ],
  },
  levels: {
    Piano: {
      level_start: [
        '《钢琴》开场慢节奏超舒服，跟着琴键走稳稳的～',
        '经典的钢琴旋律响起啦！轻踩前奏慢拍出发～',
      ],
      percents: [
        { percent: 30, text: '前奏过渡过去啦，注意前面有拐角和钻石哦~' },
        { percent: 68, text: '后半段切分音多起来了，听准重音稳住！' },
      ],
    },
    The_Piano: {
      level_start: [
        '《钢琴》开场慢节奏超舒服，跟着琴键走稳稳的～',
        '经典的钢琴旋律响起啦！轻踩前奏慢拍出发～',
      ],
      percents: [
        { percent: 30, text: '前奏过渡过去啦，注意前面有拐角和钻石哦~' },
        { percent: 68, text: '后半段切分音多起来了，听准重音稳住！' },
      ],
    },
  },
};

const COACH_PRESET: LineBank = {
  default: {
    greeting: [
      '节奏教练上线。选定曲目后直接听拍点信号。',
      '训练模式就绪，保持专注与手腕放松。',
      '随时可以开跑，注意听每小节重音落点。',
    ],
    level_start: [
      '开场第一拍看准再落指，保持手腕放松。',
      '稳住起手节拍，前几步先对齐音乐速度。',
      '专注前方视野与鼓点同步，准备入弯。',
    ],
    upcoming_burst: [
      '注意！前方进入高频连点段。',
      '急弯密拍预警，听准重音切勿抢拍！',
      '连击区间到来，按等距拍点均匀输出。',
      '前方连续转向，手指保持贴屏短促点击。',
    ],
    long_straight: [
      '进入长直线过渡段，稳住别多按。',
      '长直道恢复区，趁机核对下一个重音拍。',
      '直道阶段，放平呼吸准备下一组转向。',
    ],
    diamond_collected: [
      '钻石命中 +1（共 {diamonds} 颗）。',
      '走线标准，第 {diamonds} 颗钻石精准拾取。',
      '{percent}% 钻石拿到，继续保持中心线走位。',
      '切线无误，累计钻石 {diamonds} 颗。',
    ],
    diamond_missed: [
      '第 {percent}% 处漏吃一颗钻石，下趟注意贴边切线。',
      '{percent}% 钻石偏移错过，关注入弯提前量。',
      '此处损失 1 钻，先稳定主路线不慌乱。',
      '漏钻位于 {percent}%，复盘时可检查前一个转角时机。',
    ],
    crown_collected: [
      '皇冠拾取（{crowns}/3），继续保持。',
      '关键节点达成：第 {crowns} 颗皇冠入手。',
      '{percent}% 拿到第 {crowns} 颗皇冠，节奏稳定。',
      '三星进度 {crowns}/3，收官段保持冷静。',
    ],
    crash: [
      '失误点 {percent}%（{time}s），记下这个转折拍点。',
      '终止于 {percent}%（{time}s），观察撞击前两拍是否抢早/拖延。',
      '{percent}% 失误，建议复听此段重音节奏后再冲。',
      '本把停在 {time}s，下局重点盯住 {percent}% 前的切线。',
    ],
  },
  autopilot: {
    level_start: [
      '自动接管启动，按秘籍时间轴执行转向。',
      '执行器上线，正在跟踪开场首拍。',
      '开始按拍点脚本跑图，实时监测引导线偏差。',
    ],
    upcoming_burst: [
      '进入密拍连点区间，按步表紧凑触发。',
      '连续急弯区间，保持低抖动逐拍执行。',
      '高频段接近，严格按预设节奏点点击。',
    ],
    long_straight: [
      '进入长直线过渡段，航向稳定巡航中。',
      '直道段零操作保持，等待下一触发时刻。',
      '直线段稳定推进，偏航监控正常。',
    ],
    diamond_collected: [
      '代玩顺路收集钻石（{diamonds} 颗）。',
      '路径贴合成功，收获第 {diamonds} 颗钻石。',
      '{percent}% 精准拿钻，累计 {diamonds} 颗。',
      '中心线命中，钻石数推进至 {diamonds}。',
    ],
    diamond_missed: [
      '{percent}% 处时序微偏，错过一颗钻石。',
      '{percent}% 钻石未命中，待会儿比对引导线偏差。',
      '第 {percent}% 附近漏钻，需排查前序步骤偏移。',
    ],
    crown_collected: [
      '代玩拾取皇冠（{crowns}/3）。',
      '{percent}% 拿下第 {crowns} 颗皇冠，路线准确。',
      '进度达成：皇冠 {crowns}/3。',
    ],
    crash: [
      '{percent}%（{time}s）处轨迹偏移触发失误。',
      '执行至 {percent}% 中断，正在记录首偏点以便修订秘籍。',
      '在 {time}s 碰撞，待会儿分析该处与前几拍误差。',
    ],
  },
  levels: {},
};

const CHILL_PRESET: LineBank = {
  default: {
    greeting: [
      '泡好茶啦，今天随便跑跑几首喜欢的曲子吧～',
      '放慢心情，挑首好听的歌慢慢欣赏吧～',
      '今天不赶时间，跟着喜欢的音乐散散步就好啦！',
    ],
    level_start: [
      '放轻松，跟着背景音乐的呼吸走就好啦。',
      '不用紧张呀，像听歌一样轻轻踩节拍～',
      '前奏慢慢响起，我们顺着旋律散步出发吧～',
    ],
    upcoming_burst: [
      '前面琴键密集一点了，跟着轻快一点按～',
      '旋律突然欢快起来啦，手指轻轻跟着跳吧～',
      '这一段节拍小快，别绷太紧，顺手点过去～',
    ],
    long_straight: [
      '前面路长着呢，正好听一段副歌。',
      '一段长直路～闭上眼睛感受半秒钟旋律也好舒服呀～',
      '慢下来歇口气，这里景色好好看呢～',
    ],
    diamond_collected: [
      '顺手一颗小钻石，好看～',
      '捡到第 {diamonds} 颗闪亮小钻，心情都变好了～',
      '呀，刚好路过收下一颗钻石（{diamonds} 颗）～',
      '轻轻松松带走一颗小钻石～',
    ],
    diamond_missed: [
      '钻石溜走了也没关系，先把旋律听完呀。',
      '错过一颗小钻无所谓啦，风景才最重要～',
      '{percent}% 那颗钻悄悄躲起来了，下次再和它打招呼吧！',
    ],
    crown_collected: [
      '拿到皇冠啦，手气不错哦！',
      '哇，不知不觉就拿走第 {crowns} 颗皇冠啦（{crowns}/3）～',
      '亮晶晶的皇冠到手，今天运气真好呀～',
    ],
    crash: [
      '在 {percent}% 停下来了，深呼吸一下再继续吧～',
      '小休息一下～停在 {percent}% 也没关系，再听一遍音乐！',
      '慢慢来，我们已经走过 {time}s 的美妙旋律了呀～',
    ],
  },
  autopilot: {
    level_start: [
      '这首我来替你慢慢走完，你在旁边听歌休息就好～',
      '放着音乐歇会吧，这一程交给我顺着节拍走～',
      '接过方向盘咯，一起来欣赏这首歌吧～',
    ],
    upcoming_burst: [
      '前面节奏紧了些，我顺着旋律晃过去～',
      '琴键活泼起来啦，看我踩着轻快拍点转过去～',
      '一段热闹的连击段，轻轻巧巧跟上鼓点～',
    ],
    long_straight: [
      '这段直路好长，我们一起静静听一会琴声～',
      '顺风滑行中，长直道的风景最安逸啦～',
      '长直线过渡，让线轻轻往前飘就好～',
    ],
    diamond_collected: [
      '路过捞起一颗小钻（第 {diamonds} 颗），好看～',
      '顺手把第 {diamonds} 颗钻石装进口袋～',
      '刚好飘过钻石位置，稳稳拿到啦～',
    ],
    diamond_missed: [
      '哎呀钻石慢了半拍没蹭到，不碍事继续飘～',
      '小钻差一点没吸到呢，等会儿调一下路线再来过～',
      '没关系，先把这首音乐跑完再微调那颗钻～',
    ],
    crown_collected: [
      '我帮你把皇冠带回来了（{crowns}/3）～',
      '第 {crowns} 颗皇冠到手！今天的歌也好好听呀～',
      '顺利摘下 {crowns}/3 皇冠，继续惬意前进～',
    ],
    crash: [
      '我在 {percent}% 小迷糊碰了一下，调整下节奏再来一趟吧～',
      '停在 {percent}% 赏了会风景，待我顺一顺这一拍再来！',
      '哎呀刚才走了个小神，等我修正一下再出发～',
    ],
  },
  levels: {},
};

const MINIMAL_PRESET: LineBank = {
  default: {
    greeting: ['伴侣就绪。', '已连接，随时开始。'],
    level_start: [],
    upcoming_burst: ['前方连点预警！', '密拍连击接近。'],
    long_straight: [],
    diamond_collected: [],
    diamond_missed: ['漏钻 ({percent}%)', '{percent}% 错过钻石'],
    crown_collected: ['皇冠 +1 ({crowns}/3)', '达成 {crowns}/3 皇冠'],
    crash: [],
  },
  autopilot: {
    level_start: ['伴侣接管开跑', '自动跑图开始'],
    upcoming_burst: ['连点转向中', '密拍执行中'],
    long_straight: [],
    diamond_collected: [],
    diamond_missed: ['代玩漏钻 ({percent}%)', '{percent}% 漏钻'],
    crown_collected: ['代玩皇冠 +1 ({crowns}/3)', '达成 {crowns}/3 皇冠'],
    crash: ['代玩失误 ({percent}%)', '{percent}% ({time}s) 碰撞'],
  },
  levels: {},
};

const SILENT_PRESET: LineBank = {
  default: {
    greeting: [],
    level_start: [],
    upcoming_burst: [],
    long_straight: [],
    diamond_collected: [],
    diamond_missed: [],
    crown_collected: [],
    crash: [],
  },
  autopilot: {
    level_start: [],
    upcoming_burst: [],
    long_straight: [],
    diamond_collected: [],
    diamond_missed: [],
    crown_collected: [],
    crash: [],
  },
  levels: {},
};

const COMPANION_EN_PRESET: LineBank = {
  default: {
    greeting: [
      'Companion ready! Which track are we running today?',
      'Standing by in the corner—ready to follow your beat!',
      'Overlay active! Pick any song and let us roll!',
      'Ears tuned up! Ready to lock in on the rhythm with you.',
    ],
    level_start: [
      'Music on! Listen closely for that very first beat~',
      'Deep breath—catch the intro pulse and nail the first turn!',
      'Here we go! Stay relaxed and let your ears lead.',
      'Track rolling! Steady rhythm through every corner~',
    ],
    upcoming_burst: [
      'Rapid burst ahead! Stay sharp and do not tap early!',
      'Dense drum section coming up—fingers ready!',
      'Quick consecutive turns ahead! Lock onto the beat!',
      'Fast tap cluster incoming—keep a steady pulse!',
    ],
    long_straight: [
      'Long straight ahead—breathe and hold steady~',
      'Cruising down a clean straightaway—enjoy the melody!',
      'Wide open straight ahead—relax your wrist for half a beat.',
      'Smooth straight stretch—prep for the next corner cue.',
    ],
    diamond_collected: [
      'Nice! Diamond #{diamonds} locked in cleanly!',
      'Spot-on line! Grabbed diamond #{diamonds}!',
      'Ding! Another crystal picked up at {percent}%!',
      'So smooth—diamond #{diamonds} secured!',
    ],
    diamond_missed: [
      'Ooh, slipped past the diamond around {percent}%~',
      'Missed one diamond—keep focus on the main path first!',
      'Just half a beat off from that gem—catch it next run!',
      'Stay steady on the line; we can snag that diamond next pass!',
    ],
    crown_collected: [
      'Crown #{crowns}/3 collected!! Clean rhythm!',
      'Awesome—secured crown #{crowns}/3!!',
      'Crowned at {percent}% ({crowns}/3)! Keep pushing to 100%!',
      'Sharp cornering! Crown #{crowns}/3 is ours~',
    ],
    crash: [
      'Oops, slipped at {percent}% ({time}s)! Ready for another go?',
      'So close! Remember that beat around {percent}% for the next try.',
      'Stopped at {percent}%—you were right on pace just before that turn!',
      'Note that corner at {percent}% ({time}s) and jump right back in!',
    ],
  },
  autopilot: {
    level_start: [
      'Taking the wheel! Following the Guide Path into the rhythm!',
      'Playbook loaded! Listening closely to every beat—let us run!',
      'Autopilot engaged! Tracking the official Guide Path from beat one!',
      'Locked in on the chart—aiming for a clean run!',
    ],
    upcoming_burst: [
      'Rapid tap burst ahead—watch these corners!',
      'Tempo rising—locking onto consecutive beat turns!',
      'Fast burst section incoming—tracking every anchor!',
      'High-density taps ahead—holding tight to the line!',
    ],
    long_straight: [
      'Cruising the long straight—waiting smoothly for the next beat.',
      'Open straightaway—eyes on the upcoming turn marker.',
      'Steady glide ahead—listening for the next section.',
    ],
    diamond_collected: [
      'Grabbed diamond #{diamonds} right on route!',
      'Clean pickup! Diamond #{diamonds} secured at {percent}%!',
      'Right along the guide line—diamond #{diamonds}!',
    ],
    diamond_missed: [
      'Slipped past a diamond at {percent}%—checking if it lies off-guide!',
      'Missed one diamond near {percent}%—staying steady on main line.',
    ],
    crown_collected: [
      'Crown #{crowns}/3 secured on the run!',
      'Ding! Crown #{crowns}/3 collected at {percent}%!',
    ],
    crash: [
      'Drifted out at {percent}% ({time}s)—inspecting the local window!',
      'Stopped at {percent}% ({time}s)—checking root drift & breaks now.',
    ],
  },
  levels: {},
};

const BUILTIN_LINE_MAP: Record<BuiltinLinePresetId, LineBank> = {
  companion_neutral: COMPANION_NEUTRAL_PRESET,
  companion_en: COMPANION_EN_PRESET,
  coach: COACH_PRESET,
  chill: CHILL_PRESET,
  minimal: MINIMAL_PRESET,
  silent: SILENT_PRESET,
};

export function normalizePresetId(id: unknown): string {
  const trimmed = typeof id === 'string' ? id.trim() : '';
  if (!trimmed || trimmed === 'yunhui') return 'companion_neutral';
  return trimmed;
}

export function isBuiltinPreset(id: unknown): boolean {
  return BUILTIN_PRESET_IDS.has(normalizePresetId(id));
}

export function createCustomPresetId(name: string, existingIds: Iterable<string>): string {
  const taken = new Set<string>(BUILTIN_PRESET_IDS);
  for (const id of existingIds) taken.add(id);
  const slug = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 24);
  const prefix = slug ? `custom_${slug}` : 'custom';
  if (!taken.has(prefix)) return prefix;
  for (let i = 2; i < 1000; i++) {
    const candidate = `${prefix}_${i}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `custom_${Date.now()}`;
}

export function getPresetLines(preset: LinePresetId, customPresets: CustomLinePreset[] = []): LineBank {
  const id = normalizePresetId(preset);
  const custom = customPresets.find((p) => p.id === id);
  if (custom) return structuredClone(custom.lines);
  const builtin = BUILTIN_LINE_MAP[id as BuiltinLinePresetId];
  return structuredClone(builtin ?? COMPANION_NEUTRAL_PRESET);
}

export function resolvePresetLines(preset: LinePresetId, customPresets: CustomLinePreset[] = []): LineBank {
  return getPresetLines(preset, customPresets);
}

export function listAllPresets(customPresets: CustomLinePreset[] = [], language: 'zh' | 'en' = 'zh'): LinePresetEntry[] {
  const isEn = language === 'en';
  return [
    ...LINE_PRESET_LIST.map((p) => ({
      id: p.id,
      name: isEn ? p.nameEn : p.name,
      desc: isEn ? p.descEn : p.desc,
      nameEn: p.nameEn,
      descEn: p.descEn,
      builtin: true as const,
    })),
    ...customPresets.map((p) => ({
      id: p.id,
      name: p.name,
      desc: p.desc,
      builtin: false as const,
    })),
  ];
}

function toStringArray(v: unknown, maxLen = 12): string[] | undefined {
  if (typeof v === 'string') {
    const trimmed = v.trim();
    return trimmed ? [trimmed] : [];
  }
  if (!Array.isArray(v)) return undefined;
  const out: string[] = [];
  for (const item of v) {
    if (typeof item === 'string') {
      const trimmed = item.trim();
      if (trimmed) out.push(trimmed.slice(0, 140));
    }
    if (out.length >= maxLen) break;
  }
  return out;
}

function normalizePercentCues(v: unknown): PercentCue[] | undefined {
  if (!Array.isArray(v)) return undefined;
  const out: PercentCue[] = [];
  for (const item of v) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as { percent?: unknown; text?: unknown };
    const pct = typeof obj.percent === 'number' && Number.isFinite(obj.percent)
      ? Math.round(obj.percent)
      : -1;
    const text = typeof obj.text === 'string' ? obj.text.trim().slice(0, 140) : '';
    if (pct >= 1 && pct <= 99 && text) {
      out.push({ percent: pct, text });
    }
  }
  return out.length > 0 ? out : undefined;
}

function normalizeLevelLineSet(raw: unknown): LevelLineSet {
  const obj = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const out: LevelLineSet = {};
  const assign = (key: keyof Omit<LevelLineSet, 'percents'>) => {
    const arr = toStringArray(obj[key]);
    if (arr !== undefined) out[key] = arr;
  };
  assign('level_start');
  assign('upcoming_burst');
  assign('long_straight');
  assign('diamond_collected');
  assign('diamond_missed');
  assign('crown_collected');
  assign('crash');
  const percents = normalizePercentCues(obj.percents);
  if (percents !== undefined) out.percents = percents;
  return out;
}

export function normalizeLineBank(raw: unknown, fallback?: LineBank): LineBank {
  const base = fallback ? structuredClone(fallback) : getPresetLines('companion_neutral');
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;

  if (obj.default && typeof obj.default === 'object') {
    const defRaw = obj.default as Record<string, unknown>;
    const normalized = normalizeLevelLineSet(defRaw);
    const greeting = toStringArray(defRaw.greeting ?? obj.greeting);
    base.default = {
      ...base.default,
      ...normalized,
      ...(greeting !== undefined ? { greeting } : {}),
    };
  } else {
    // Allow flat partial updates on default
    const normalized = normalizeLevelLineSet(obj);
    const greeting = toStringArray(obj.greeting);
    base.default = {
      ...base.default,
      ...normalized,
      ...(greeting !== undefined ? { greeting } : {}),
    };
  }

  if (obj.autopilot && typeof obj.autopilot === 'object' && !Array.isArray(obj.autopilot)) {
    base.autopilot = {
      ...(base.autopilot ?? {}),
      ...normalizeLevelLineSet(obj.autopilot),
    };
  }

  if (obj.levels && typeof obj.levels === 'object' && !Array.isArray(obj.levels)) {
    const nextLevels: Record<string, LevelLineSet> = {};
    for (const [k, v] of Object.entries(obj.levels as Record<string, unknown>)) {
      const key = k.trim();
      if (!key) continue;
      nextLevels[key] = normalizeLevelLineSet(v);
    }
    base.levels = nextLevels;
  }

  return base;
}

export function normalizeCustomPresets(raw: unknown): CustomLinePreset[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomLinePreset[] = [];
  const seen = new Set<string>(BUILTIN_PRESET_IDS);
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const rawId = typeof rec.id === 'string' ? rec.id.trim().slice(0, 48) : '';
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 32) : '';
    if (!name) continue;
    const id = rawId && !seen.has(rawId) && rawId !== 'yunhui'
      ? rawId
      : createCustomPresetId(name, seen);
    seen.add(id);
    const desc = typeof rec.desc === 'string' ? rec.desc.trim().slice(0, 120) : '玩家自制台词预设';
    const lines = normalizeLineBank(rec.lines, getPresetLines('companion_neutral'));
    out.push({ id, name, desc: desc || '玩家自制台词预设', builtin: false, lines });
    if (out.length >= 24) break;
  }
  return out;
}

export interface PersistedLinesState {
  customized: boolean;
  preset: LinePresetId;
  lines: LineBank;
  customPresets: CustomLinePreset[];
}

export async function loadPersistedLines(filePath: string, defaultPreset: LinePresetId): Promise<PersistedLinesState> {
  const safeDefault = normalizePresetId(defaultPreset);
  try {
    const txt = await readFile(filePath, 'utf8');
    const parsed = JSON.parse(txt) as Partial<PersistedLinesState>;
    const customPresets = normalizeCustomPresets(parsed.customPresets);
    const rawPreset = parsed.preset ? normalizePresetId(parsed.preset) : safeDefault;
    const validPreset = isBuiltinPreset(rawPreset) || customPresets.some((p) => p.id === rawPreset)
      ? rawPreset
      : safeDefault;
    const customized = Boolean(parsed.customized);
    const lines = customized
      ? normalizeLineBank(parsed.lines, getPresetLines(validPreset, customPresets))
      : getPresetLines(validPreset, customPresets);
    return { customized, preset: validPreset, lines, customPresets };
  } catch {
    const customPresets: CustomLinePreset[] = [];
    const fallbackPreset = isBuiltinPreset(safeDefault) ? safeDefault : 'companion_neutral';
    return {
      customized: false,
      preset: fallbackPreset,
      lines: getPresetLines(fallbackPreset),
      customPresets,
    };
  }
}

export async function savePersistedLines(filePath: string, state: PersistedLinesState): Promise<void> {
  await mkdir(dirname(filePath), { recursive: true });
  await writeFile(filePath, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
}

export function buildAiLinesBrief(opts: {
  stylePrompt: string;
  current: LineBank;
  recentLevels: LevelHistoryStats[];
  language?: 'zh' | 'en';
}): string {
  const isEn = opts.language === 'en';
  const levelsDesc = opts.recentLevels.length > 0
    ? opts.recentLevels.slice(0, 5).map((l) => `${l.level}(${l.bestPercent}%)`).join(', ')
    : 'Piano, The_Beach, The_Alley';
  const style = opts.stylePrompt.trim()
    || (isEn ? 'Natural, lively rhythm-game companion short bubbles' : '自然活泼的节奏游戏伴侣短气泡');

  if (isEn) {
    return [
      'Output ONLY a single JSON object generating short English overlay bubbles for Dancing Line (each 3-12 words, single line; variables {percent} {time} {diamonds} {crowns} {level_title}; omit clear/exit).',
      `Style: ${style}`,
      `Sample levels: ${levelsDesc}`,
      'Schema: {"default":{"greeting":["4 lines"],"level_start":["4 lines"],"upcoming_burst":["4 lines"],"long_straight":["4 lines"],"diamond_collected":["4 lines"],"diamond_missed":["4 lines"],"crown_collected":["4 lines"],"crash":["4 lines"]},"autopilot":{"level_start":["4 lines"],"upcoming_burst":["4 lines"],"long_straight":["4 lines"],"diamond_collected":["4 lines"],"diamond_missed":["4 lines"],"crown_collected":["4 lines"],"crash":["4 lines"]},"levels":{"The_Piano":{"level_start":["2 lines"],"percents":[{"percent":30,"text":"Milestone cue"}]}}}',
    ].join('\n');
  }

  return [
    '仅输出一个 JSON 对象，为《跳舞的线》角落伴侣生成短气泡台词（每条 8~24 字、禁换行；可用变量 {percent} {time} {diamonds} {crowns} {level_title}；不写 clear/exit）。',
    `风格：${style}`,
    `常见关卡：${levelsDesc}`,
    '结构：{"default":{"greeting":["4条"],"level_start":["4条"],"upcoming_burst":["4条"],"long_straight":["4条"],"diamond_collected":["4条"],"diamond_missed":["4条"],"crown_collected":["4条"],"crash":["4条"]},"autopilot":{"level_start":["4条"],"upcoming_burst":["4条"],"long_straight":["4条"],"diamond_collected":["4条"],"diamond_missed":["4条"],"crown_collected":["4条"],"crash":["4条"]},"levels":{"The_Piano":{"level_start":["2条"],"percents":[{"percent":30,"text":"节点提示"}]}}}',
  ].join('\n');
}

export function extractLineBankFromModelOutput(rawText: string, fallback: LineBank): LineBank | null {
  const trimmed = rawText.trim();
  if (!trimmed) return null;
  const fence = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  const candidate = fence?.[1] ?? (() => {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    return start >= 0 && end > start ? trimmed.slice(start, end + 1) : '';
  })();
  if (!candidate) return null;
  try {
    const parsed = JSON.parse(candidate) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const obj = parsed as Record<string, unknown>;
    if (!obj.default && !obj.autopilot && !obj.levels) return null;
    return normalizeLineBank(parsed, fallback);
  } catch {
    return null;
  }
}
