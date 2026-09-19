import type { Encouragement } from '@/types';

/**
 * 抢跑（超前学习）专属鼓励语（DECISIONS D11）。
 *
 * 与日常打卡鼓励语（`encouragements.ts`）分开存放 —— 因为语气强度不同：
 * 日常语是「你今天做到了」，抢跑语是「你今天跑在了计划前面」。
 *
 * 文案约束（延续 PRD P0-24 负面清单，并新增抢跑场景的禁止词）：
 *  禁止：落后 / 失败 / 惩罚 / 又没 / 必须 / 加油冲 / 逾期
 *  禁止：你终于 / 别偷懒 / 总算 / 别人都在学（隐性施压或与他人比较）
 *
 * 抢跑是**奖励**，不是义务。任何一条读起来像「你本该更快」都是错的。
 */
export const AHEAD_ENCOURAGEMENTS: Encouragement[] = [
  { id: 'ahead-01', text: '你今天跑在了计划前面，这多出来的一节，是给未来的自己攒的底气。', tone: 'cheer' },
  { id: 'ahead-02', text: '多学一节，不是为了赶谁，是让明天的你少背一点。', tone: 'warm' },
  { id: 'ahead-03', text: '抢跑成功。你已经把「今天」和「明天」都照顾到了。', tone: 'cheer' },
  { id: 'ahead-04', text: '进度条往前跳了一格，这一格是你自己争取来的。', tone: 'cheer' },
  { id: 'ahead-05', text: '今天的你比计划多走了一小步，剩下的路就短了一小截。', tone: 'warm' },
  { id: 'ahead-06', text: '抢出来的这点时间，会在某个加班的晚上替你挡一下。', tone: 'warm' },
  { id: 'ahead-07', text: '你刚刚把明天的任务提前领走了，明天会轻松很多。', tone: 'cheer' },
  { id: 'ahead-08', text: '多学的那一节不会浪费，它会变成考场上的一点从容。', tone: 'warm' },
  { id: 'ahead-09', text: '领先一点点，也是领先。今天的节奏在你手里。', tone: 'cheer' },
  { id: 'ahead-10', text: '你不只是在完成计划，你在把计划往后推着走。', tone: 'cheer' },
  { id: 'ahead-11', text: '这一节是额外赚到的，学得踏实就好，不用逼自己每天都这样。', tone: 'gentle' },
  { id: 'ahead-12', text: '抢跑不是任务，是今天状态刚好，那就顺势多走一步。', tone: 'gentle' },
  { id: 'ahead-13', text: '提前学完的这一节，已经帮你把后面的日程腾出了一块空地。', tone: 'warm' },
  { id: 'ahead-14', text: '今天的超额，是给忙起来的那几天预存的余量。', tone: 'warm' },
  { id: 'ahead-15', text: '把明天的课今天啃了，明天就只剩复习的轻松。', tone: 'cheer' },
  { id: 'ahead-16', text: '进度提前了。剩下的计划我已经帮你重新排好，往后会更顺一些。', tone: 'cheer' },
];

/** 抢跑激励层的固定标题与副标题 */
export const AHEAD_COPY = {
  title: '你今天抢跑了',
  subtitle: '多学的那一节，已经帮你把后面的日程腾轻了',
  minutesLabel: '抢跑时长',
  equivalentLabel: '相当于提前',
  unitDay: '天',
  unitMinute: '分钟',
  rescheduledTitle: '剩余计划已重排',
  rescheduleFailed: '重排没成功，原来的计划完好无损，不影响你继续打卡。',
  buttonConfirm: '好，继续',
  buttonNext: '再超前学一节',
  entryLabel: '超前学一节',
  entryHint: '把下一个待学的新课拉到今天',
  noCandidate: '接下来的内容都已经排进日程了，先按计划走就好。',
  todayPulled: '已拉到今日待办',
} as const;
