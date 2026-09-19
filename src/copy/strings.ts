/**
 * 全站面向用户的文案常量。
 * 铁律：组件内禁止硬编码中文长句，一律从这里取。
 * 所有文案必须能通过 copy-rules 的负面清单校验（P0-24）。
 */

export const COMMON = {
  appName: '会计上岸搭子',
  tagline: '排得完的计划，才有机会走完',
  cancel: '再想想',
  confirm: '就按这样',
  save: '保存',
  back: '返回',
  next: '下一步',
  finish: '完成',
  close: '关闭',
  loading: '正在为你准备内容',
  none: '还没有内容',
  today: '今天',
  yesterday: '昨天',
  tomorrow: '明天',
  minutesSuffix: '分钟',
  minutesShort: 'min',
  hoursUnit: '小时',
  dayUnit: '天',
  chapterUnit: '章',
  questionUnit: '题',
  optional: '可选',
  emptyHint: '这里还空着，等你慢慢填满',
};

export const NAV = {
  today: '今日',
  plan: '计划',
  progress: '进度',
  mine: '我的',
};

export const ONBOARDING = {
  stepOf: (cur: number, total: number): string => `第 ${cur} 步 / 共 ${total} 步`,
  step1Title: '先认识一下你',
  step1Subtitle: '我们会据此安排接下来一整年的路',
  step1ExamLabel: '你要考这几场（已为你选好）',
  step1Total: (subjects: number, chapters: number): string => `共 ${subjects} 个科目，${chapters} 个章节`,
  step2Title: '考试日期（先按预估排）',
  step2Estimated: '2027 年官方日期还没公布，以下按历年规律推算',
  step2EstimatedFixHint: '官方公布后可以随时回来改，我会重新给你排',
  step2MilestoneBox: '关键节点（已自动排进计划）',
  step2QualificationHint: '中级报名有工作年限要求，方便时确认一下就好',
  step3Title: '你的时间',
  step3Weekday: '工作日',
  step3Weekend: '周末',
  step3TotalPerWeek: (hours: string): string => `合计 ≈ ${hours} / 周`,
  step3SpringHint: '春节那几天已经设为假期模式，量会小一些',
  step4Title: '选个节奏',
  step4Subtitle: '这一年不容易，我们先把话说清楚',
  step4ChangeableNote: '任何时候都可以在设置里改，计划会跟着重排',
  generate: '生成我的计划',
  generating: '正在把 122 章排进这一年',
  generateDone: '排好了，我们从今天开始',
  slotEnable: '启用',
  slotDisable: '暂不排',
};

export const INTENSITY = {
  steadyName: '稳健',
  steadyDesc: '先把初级和中级稳稳拿下',
  steadyNote: '注会这边会学到够用为止，剩下的先记着',
  standardName: '标准',
  standardDesc: '三证一起往前推',
  standardNote: '周均投入更多，缓冲会比较薄',
  sprintName: '冲刺',
  sprintDesc: '三证全取',
  sprintNote: '需要你把大部分空闲时间留给它',
};

export const HOME = {
  greetingMorning: '早上好',
  greetingAfternoon: '下午好',
  greetingEvening: '晚上好',
  streakDays: (n: number): string => `连续 ${n} 天`,
  streakStart: '今天会是第一天',
  daysToExam: (name: string, days: number): string => `距 ${name} 还有 ${days} 天`,
  daysToExamToday: (name: string): string => `${name} 就在今天`,
  nowSlot: (slotName: string, minutes: number): string => `现在该学 · ${slotName} ${minutes} 分钟`,
  currentTaskEmpty: '今天的任务都完成啦，剩下的时间属于你自己',
  todayRest: '今天是休息日，好好歇着',
  todayProgress: (planned: number, done: number): string => `今日计划 ${planned} 分钟 · 已完成 ${done} 分钟`,
  todayListTitle: '今天还有',
  todayListEmpty: '今天的安排就这些了',
  bonusTitle: '今天还有空？可以加餐',
  bonusNote: '多学一点当然好，不学也完全没关系',
  startLearn: '开始学习',
  stopLearn: '学完了',
  skipToday: '今天先跳过',
  goQuiz: '去自测',
  doneCheckbox: '已完成',
  doneNoQuiz: '已完成',
  completeCheckIn: '完成打卡',
  extraTaskDeferred: (minutes: number): string => `已摊进今天 ${minutes} 分钟`,
  taskMetadata: (course: string, lesson: string): string => `${course} · ${lesson}`,
  dongaoHint: '打开东奥，搜上面这门课',
  timerRunning: '计时中',
  timerStopped: '暂停中',
  careMode: '这周先缓一缓，我们把量调小了',
  careModeDays: (days: number): string => `接下来 ${days} 天会比平时少一点点`,
  restDayNote: '今天没有安排，休息也是计划的一部分',
  crashModeNote: '冲刺期，我们把时间集中用起来',

  /* 决策 B：计划内自主复习日（有日计划、非休息日、但当天排课量为 0） */
  idleDayNote: '今天计划里留出来自主复习，不是漏排',
  idleDayTitle: '今天没排课，留给你自己安排',
  idleDayHint: '这天的主线内容已经排完了，剩下的时间你想怎么用都好',
  idleDayGo: '去看看',
  /**
   * 兜底空态的 hint（非休息日、也非自主复习日，却查不到任务：计划未生成 / 数据未就绪）。
   * 决策 B 评审 P3：此前这里复用 `restDayNote`（"休息也是计划的一部分"），
   * 与 "今天的安排就这些了" 自相矛盾，且给非休息日挂休息日文案正是决策 B 要消除的误读。
   */
  noTaskHint: '等计划准备好就显示在这里，也可以去「我的」里生成一次',

  /* DECISIONS D12：打卡卡片四类信息（今日章节 / 注会覆盖 / 补漏清单 / 免责） */
  studyBriefTitle: '今天先学这几章',
  studyBriefEmpty: '今天没有新章节，把前面看过的顺一遍就很好',
  studyBriefLine: (subject: string, no: number, title: string, teacher: string, course: string): string =>
    `${subject} · 第 ${no} 章 ${title}（东奥：${teacher} · ${course}）`,
  studyBriefLinePlain: (subject: string, no: number, title: string): string =>
    `${subject} · 第 ${no} 章 ${title}`,
  studyBriefDongao: (teacher: string, course: string): string => `东奥 · ${teacher} · ${course}`,

  coverageTitle: '注会这一程顺带覆盖到的',
  coverageSummary: (n: number): string => `同时覆盖了初级、中级里的 ${n} 个考点`,
  coverageCollapse: '展开看明细',
  coverageExpand: '收起',
  coverageBySubject: (name: string, covered: number, gap: number): string =>
    `${name}：覆盖 ${covered} · 补漏 ${gap}`,

  gapTitle: '初级、中级这几处要单独留一眼',
  gapNote: '下面这些不在注会课程里，遇到时多留个心就好',
  gapTaxBadge: '税法专项',
  gapEmpty: '目前没有额外的缺口，按计划走就好',
  gapSourceLine: (cpa: string): string => `依据：注会 ${cpa}`,
  gapChapterLabel: (no: number, title: string): string => `第 ${no} 章 ${title}`,
  coverageDisclaimer: '覆盖关系为学习路径参考，以官方考纲为准',
};

export const PLAN = {
  title: '学习计划',
  range: (from: string, to: string, days: number): string => `${from} → ${to} · 共 ${days} 天`,
  regenerate: '重新排',
  phaseTitle: '四阶段节奏',
  weekTitle: '本周',
  weekNote: '量是按你的节奏排的',
  exceptionNote: '被标记为休息的日子会跳过',
  overtimeNote: '加班日已经减了一半的量',
  holidayNote: '假期模式的日子只留一点复习',
  subjectTitle: '按科目',
  milestoneTitle: '关键节点',
  chaptersDone: (done: number, total: number): string => `${done}/${total} 章`,
  hoursPlanned: (h: number): string => `${h} 学时`,
  notStarted: '还没开始',
  stageTag: (name: string): string => `阶段 · ${name}`,
  daysToExam: (days: number): string => `距考 ${days} 天`,
  sprintBadge: '进入冲刺期',
  overlapBadge: (ratio: number): string => `与注会重叠 ${Math.round(ratio * 100)}%`,
  phaseNames: {
    P1: '筑基期',
    P2: '攻坚期',
    P3: '注会攻坚期',
    P4: '终极冲刺',
  } as Record<string, string>,
  trimNoticeTitle: '先说清楚这一年怎么走',
  trimNotice:
    '按这个节奏，我们先保住初级和中级。注会这边，会计学到够用，财管先刷到基础分，经济法基本能走完。有几章先留着，等你把强度调高一点，我再给你补上。',
  trimRatio: (ratio: number): string => `当前可用时间约为所需时间的 ${Math.round(ratio * 100)}%`,
  trimSummary: (hours: number, subjects: number): string => `已为你保留 ${hours} 学时，覆盖 ${subjects} 个科目`,
  noPlan: '还没有生成计划，去「我的」里点一下生成',
  regenerateDone: '重新排好了，已完成的部分没有动',
  /* 决策 B：本周列表中「计划内自主复习日」的标记 */
  idleBadge: '自主复习',

  /* DECISIONS D8：供需覆盖 —— 让用户一眼看到「这一年排得完」 */
  coverageTitle: '这一年排得完吗',
  coverageGood: '全都排得下',
  coverageTight: '还有点挤',
  coverageRatioNote: (supplyHours: number, demandHours: number, ratio: number): string =>
    `可用 ${supplyHours} 小时 · 内容需要 ${demandHours} 小时 · 可支配 ${ratio.toFixed(2)} 倍`,
  coverageBufferNote: (hours: number): string => `排完之后还剩约 ${hours} 小时余量`,
  coverageNeedMoreNote: '按现在的强度还差一点，往上调一档就能全排下',
  coverageExplain: '余量就是容错空间：临时加班、状态不好，都从这里扣，不用回头补。',
  coverageClosingNote: (minutes: number): string =>
    `每月月底最后一天 + 月初 1/2/3 号已设为结账日，只留 ${minutes} 分钟轻量内容。`,
  coverageHolidayNote: (days: number): string =>
    `法定节假日共 ${days} 天，已按当天可用时间排成黄金复习期。`,
};

export const PROGRESS = {
  title: '进度',
  ringLabel: '总进度（已完成学时 / 计划总学时）',
  ringHours: (done: number, total: number): string => `${done} / ${total}`,
  streakCurrent: '连续',
  streakBest: '最长纪录',
  weekHours: (h: number): string => `本周已学 ${h}`,
  weekCheckIn: (done: number, total: number): string => `本周打卡 ${done}/${total} 天`,
  deviationTitle: '与计划相比',
  deviationAhead: (days: number): string => `快了 ${days} 天，状态不错`,
  deviationBehind: (days: number): string => `慢了 ${days} 天，我们慢慢追`,
  deviationEven: '正好，节奏刚刚好',
  heatmapTitle: '打卡热力图',
  heatmapHint: '点任意一格看当天的明细',
  heatmapLegend: ['未安排', '<25%', '<50%', '<100%', '完成'],
  /* DECISIONS D9 / D10 / D11：热力图的特殊日图例 */
  heatmapLight: '结账日·轻量',
  heatmapHoliday: '法定假日',
  heatmapIdle: '自主复习',
  heatmapAhead: '抢跑',
  subjectTitle: '各科完成度',
  pendingListTitle: '先欠着清单',
  pendingListEmpty: '暂时没有欠着的章节',
  pendingRestore: '捡回来',
  pendingRestoreAll: '全部捡回来',
  pendingItemNote: '这章先欠着，以后再说',
  dayDetailTitle: '当天明细',
  dayDetailEmpty: '这天没有记录',
  dayDetailMinutes: (n: number): string => `学了 ${n} 分钟`,
  dayDetailQuiz: (correct: number, total: number): string => `自测 ${correct}/${total} 题`,
  snapshotEmpty: '还没有进度数据，打完第一次卡就有了',
};

export const QUIZ = {
  title: '章节自测',
  /* 标题带上正在测的章节名（DECISIONS 遗留 #2） */
  titleOf: (chapterTitle: string): string => `章节自测 · ${chapterTitle}`,
  progress: (cur: number, total: number): string => `第 ${cur} / ${total} 题`,
  typeSingle: '单选',
  typeMultiple: '多选',
  typeJudge: '判断',
  multipleTip: '漏选不得分，选全才得分',
  prevQuestion: '上一题',
  nextQuestion: '确定，下一题',
  quit: '先不做了',
  submit: '交卷看结果',
  resultTitle: (correct: number, total: number): string => `答对 ${correct} / ${total} 题`,
  resultImprove: (n: number): string => `比上一次多对 ${n} 题，这一章稳了些`,
  resultSame: '这一章有印象了',
  resultFirst: '第一遍做成这样已经很好',
  answerLabel: '正确答案',
  yourAnswerLabel: '你的答案',
  explanationLabel: '解析',
  wrongCollected: '已收进错题本',
  retryWrong: (n: number): string => `重练本章错题（${n}）`,
  finishCheckIn: '完成打卡',
  noQuestions: '这一章的题还在路上',
  lockedHint: '看完课再来测会更顺手，想直接测也完全可以',
  /* 题库每章 2–4 题，设置里的自测题量大于本章题池时 pickQuestions 会用同科目其它章节补齐。
   * 这种「混章」必须在页面上说清楚，否则 attempt 记在本章名下，章节正确率会被误读。 */
  mixedChapters: (foreign: number): string => `本套还有 ${foreign} 题来自同科其它章节`,
  /* KI-1：裸 /quiz（未指定章节）且兜底也取不到章节时的中性文案。
   * 旧文案说"这一章"，但无参场景根本没有"这一章"，属于误导；带 ?chapter= 的
   * 既有场景继续用上面那两条，不改。 */
  noChapterQuestions: '还没有可以测的章节',
  noChapterHint: '先看一节课，学完就有题了',
  emptyAnswerHint: '选一个答案吧',
};

export const REWARD = {
  checkInSuccess: '打卡成功',
  checkInDay: (date: string): string => `${date}`,
  streakLine: (n: number): string => `连续第 ${n} 天`,
  minutesLine: (n: number): string => `今天学了 ${n} 分钟`,
  keepIt: '收下这句',
  oneMore: '再来一题',
  wordLevelLabel: (lv: string): string => lv,
  wordTipLabel: '记忆提示',
  defaultEncouragement: '今天这一步，算数的。',
};

export const REMINDER = {
  enableTitle: '开启提醒',
  enableNote: '我们只在你说要的时候才请求授权',
  enableButton: '开启浏览器通知',
  disableButton: '关掉浏览器通知',
  icsButton: '导出到日历',
  icsTitle: '日历提醒（最可靠）',
  icsNote: 'iOS 上的网页推送可能收不到，用系统日历最稳。',
  honestNote: 'iOS 上网页推送可能会迟到，建议在电脑端用通知、手机上用日历。打开我也会提醒你。',
  deniedNote: '没关系，我们还有日历提醒',
  desktopNote: '保持这个标签页开着，到了时间我会轻轻提醒你。',
  iosGuideTitle: '把我放到主屏幕吧',
  iosGuideBody: '点底部「分享」→「添加到主屏幕」，之后就能全屏使用，像 App 一样。',
  iosGuideDone: '知道了',
  notifyBody: (slotName: string, subject: string, minutes: number): string =>
    `${slotName} ${minutes} 分钟 · ${subject}`,
  notifyList: (subject: string, minutes: number): string => `${subject} · 约 ${minutes} 分钟`,
  taskReminderPrefix: '该看这一讲了',

  /* 今日任务卡（ARCH 1.4 L0）：冷启动 / 从后台切回时的一次性提示 */
  todayCardTitle: '今天先看这些',
  todayCardSubtitle: (count: number, minutes: number): string => `还有 ${count} 项 · 约 ${minutes} 分钟`,
  todayCardMore: (count: number): string => `后面还有 ${count} 项`,
  todayCardGo: '去打卡',
  todayCardLater: '晚点再说',
};

export const DEFER = {
  noticeTitle: '昨天的安排留了一点尾巴',
  noticeBody: (date: string, minutes: number, days: number): string =>
    `${date} 还差 ${minutes} 分钟，我摊到了接下来 ${days} 天，每天多一点点。`,
  noticeTail: '这几天的量还是不多，放心。',
  viewAdjust: '查看调整',
  accept: '就按这样',
  makeupTitle: '昨天补打卡',
  makeupButton: '补打卡',
  makeupWindowClosed: '补卡入口已经到点关闭了，我们先看今天',
  makeupDone: '补上了，之前摊出去的量已经撤回',
  droppedTitle: '这几项先欠着',
  droppedHint: (n: number): string => `有 ${n} 项排不下了，先放在这里`,
  careModeTitle: '这周先缓一缓',
  careModeBody: '连着几天没学完，我把接下来一周的量调小了。我们把节奏找回来就好。',
};

export const SETTINGS = {
  title: '设置',
  examsTitle: '考试与节点',
  examsNote: '官方公布后可以回来改，计划会跟着重排',
  slotsTitle: '学习时段',
  slotsNote: '工作日与周末分别设置，随时可调',
  intensityTitle: '强度档位',
  reminderTitle: '提醒方式',
  subjectsTitle: '科目与章节',
  subjectsNote: '可以单科停学',
  bankTitle: '题库',
  bankNote: '题目依据 2026 年度教材，2027 教材下发后部分题目可能过时',
  quizCountTitle: '每日自测题量',
  dataTitle: '数据',
  dataExport: '导出备份 JSON',
  dataImport: '导入备份',
  dataBackupNever: '上次备份：还没有过',
  dataBackupAt: (d: string): string => `上次备份：${d}`,
  dataBackupHint: '建议每周导出一次，换设备时就不慌了',
  offlineTitle: '离线',
  offlineNote: '已经缓存好了，断网也能打开、打卡、做题',
  aboutTitle: '关于',
  aboutNote: '数据只存在这台设备上，我们不上传任何东西',
  crashLeaveTitle: '考前假期',
  crashLeaveNote: '勾选后，考前那 5 天会排成一整块冲刺时间',
  deferWindowTitle: '顺延窗口',
  deferWindowNote: '没学完的量摊到接下来几天',
  exportRange7: '未来 7 天',
  exportRange30: '未来 30 天',
  exportRange90: '未来 90 天',
  icsExported: '日历文件已生成',
  notificationOn: '已开启',
  notificationOff: '未开启',
  imported: '导入成功，数据已经还原',
  saveDone: '保存好了，计划会跟着更新',
  regenerateHint: '改完日期或档位后，计划会自动重排，已完成的不受影响',
  lunchSlot: '午休时段',
  commuteSlot: '通勤时段',
  fragmentHint: '碎片时段只排复习、自测和单词，不排新课',
  /* DECISIONS D9 / D10 / D11：结账日、法定节假日、抢跑 */
  calendarTitle: '日历节奏',
  closingNote: '每月最后一天和 1、2、3 号是结账高峰，这几天只留一点轻量内容，不排新课',
  closingEnabled: '结账日轻量模式',
  closingMinutes: '结账日每天学',
  holidayNote: '节假日默认当黄金复习期。走亲访友忙不过来的假期，可以单独切成轻量',
  holidayGolden: '黄金复习期',
  holidayLight: '轻量',
  aheadReschedule: '超前学完后自动重排剩余计划',
  aheadRescheduleNote: '把多学掉的内容从后面几天扣掉，让日程轻一点',
};

export const ERROR = {
  generic: '这里出了点小状况，我们再试一次',
  quizMissing: '没找到这套题，换个章节试试',
  planFailed: '计划没能生成出来，我们稍后再试一次',
  importBadFormat: '这个文件看起来不是我们导出的备份',
  importVersionTooNew: '备份版本比当前版本新，先更新一下应用',
  makeupClosed: '超过 24 小时了，补卡入口已经关上',
  storageFailed: '这次读写没成功，不影响已经保存的内容',
};

/**
 * 决策 B · 计划内自主复习日的建议文案。
 *
 * 评审 P4：这些文案原先内联在 `src/domain/idle-day.ts` 里，不在 STRINGS 树中，
 * 因此**逃过了 copy-guard 的 P0-24 负面词扫描**。现统一搬进这里，纳入守卫。
 * `idle-day.ts` 只保留 id / route，`title` / `hint` 一律取自本块。
 */
export const IDLE = {
  /* 方案②：只列 App 现成就能承接的三件事，不为兑现建议而新增功能 */
  weakTitle: '回看一个薄弱章节',
  weakHint: '挑一章最不熟的，看一遍就够',
  progressTitle: '看看已经学到哪了',
  progressHint: '进度和坚持天数都在这一页',
  aheadTitle: '往前多学一节',
  aheadHint: '今天状态好就多走一点，剩下的会自动重排',
} as const;

export const STRINGS = {
  COMMON,
  NAV,
  ONBOARDING,
  INTENSITY,
  HOME,
  PLAN,
  PROGRESS,
  QUIZ,
  IDLE,
  REWARD,
  REMINDER,
  DEFER,
  SETTINGS,
  ERROR,
} as const;
