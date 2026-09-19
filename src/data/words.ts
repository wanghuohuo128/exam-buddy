import type { Word, WordLevel } from '@/types';

/**
 * 26 张单词卡 —— 直接取自 PRD 9.2 原文，不得改写。
 */

type Row = [string, string, string, string, string, string, string?, WordLevel?];

const RAW: Row[] = [
  ['persist', '/pəˈsɪst/', 'v.', '坚持；执意', 'If you persist, this chapter will make sense.', '再坚持一下，这章就讲得通了。', 'per(一直)+sist(站)=一直站着', 'CET4'],
  ['steady', '/ˈstedi/', 'adj.', '稳定的；踏实的', 'Slow but steady progress beats a brilliant start.', '慢而稳的进步胜过惊艳的开始。', '联想 steady job 稳定工作', 'CET4'],
  ['compound', '/kəmˈpaʊnd/', 'v./n.', '复利增长；化合物', 'Small efforts compound into big results.', '微小的努力会复利成巨大的成果。', '财管高频：复利', 'CET4'],
  ['deadline', '/ˈdedlaɪn/', 'n.', '截止日期', 'The exam deadline is far, but today is not.', '考试截止日还远，但今天不是。', 'dead+line 死线', 'CET4'],
  ['balance', '/ˈbæləns/', 'n./v.', '余额；平衡；使平衡', 'Debits and credits must balance.', '借方与贷方必须平衡。', '会计核心词', 'CET4'],
  ['asset', '/ˈæset/', 'n.', '资产', 'Knowledge is the only asset that never depreciates.', '知识是唯一不会折旧的资产。', '固定资产 fixed asset', 'CET4'],
  ['depreciation', '/dɪˌpriːʃiˈeɪʃn/', 'n.', '折旧', 'We record depreciation every year.', '我们每年计提折旧。', 'de(向下)+preci(价值)', 'CET6'],
  ['revenue', '/ˈrevənjuː/', 'n.', '收入；营业收入', 'Revenue is recognized when goods are delivered.', '收入在商品交付时确认。', '与 profit 区分：收入≠利润', 'CET6'],
  ['budget', '/ˈbʌdʒɪt/', 'n./v.', '预算；编制预算', 'Budget your time like you budget your money.', '像规划金钱一样规划你的时间。', '中级财管第 3 章', 'CET4'],
  ['momentum', '/moʊˈmentəm/', 'n.', '势头；动力', "Don't break the momentum — study a little today.", '别断了势头，今天学一点点就好。', 'moment(时刻)+-um', 'CET6'],
  ['routine', '/ruːˈtiːn/', 'n.', '常规；例行习惯', 'A 30-minute morning routine beats a 3-hour weekend plan.', '三十分钟的晨间习惯胜过三小时的周末计划。', undefined, 'CET4'],
  ['consistency', '/kənˈsɪstənsi/', 'n.', '一致性；持续性', 'Consistency matters more than intensity.', '持续性比强度更重要。', 'consist(组成)+-ency', 'CET6'],
  ['distract', '/dɪˈstrækt/', 'v.', '使分心', 'Put your phone away; it only distracts you.', '把手机收起来，它只会让你分心。', 'dis(分开)+tract(拉)', 'CET4'],
  ['clarify', '/ˈklærəfaɪ/', 'v.', '澄清；弄明白', 'Let me clarify this accounting entry.', '让我把这个分录讲清楚。', 'clar(清楚)+-ify', 'CET6'],
  ['accumulate', '/əˈkjuːmjəleɪt/', 'v.', '积累', 'Points accumulate day by day.', '分数是一天一天攒出来的。', 'ac-+cumul(堆积)', 'CET6'],
  ['commitment', '/kəˈmɪtmənt/', 'n.', '承诺；投入', 'Showing up is a commitment to yourself.', '出现本身，就是对自己的承诺。', 'commit(承诺)+-ment', 'CET6'],
  ['resilient', '/rɪˈzɪliənt/', 'adj.', '有韧性的；能恢复的', "Be resilient — one bad day doesn't erase your progress.", '有韧性一点，糟糕的一天抹不掉你的进步。', 're(回)+sil(跳)=弹回来', 'CET6'],
  ['progress', '/ˈprɑːɡres/', 'n.', '进步；进展', 'Track your progress, not your perfection.', '记录进步，而不是完美。', 'pro(向前)+gress(走)', 'CET4'],
  ['expense', '/ɪkˈspens/', 'n.', '费用；开支', 'Every expense needs a proper receipt.', '每笔费用都需要合规票据。', '初级实务高频', 'CET4'],
  ['audit', '/ˈɔːdɪt/', 'n./v.', '审计', 'The auditor will audit the accounts next month.', '审计师下月将审计账目。', '注会六科之一', 'CET6'],
  ['incentive', '/ɪnˈsentɪv/', 'n.', '激励；动机', 'A small reward is a good incentive.', '小小的奖励就是很好的激励。', undefined, 'CET6'],
  ['milestone', '/ˈmaɪlstoʊn/', 'n.', '里程碑', 'Finishing Chapter 6 is a real milestone.', '学完第六章是个真正的里程碑。', 'mile(英里)+stone(石)', 'CET6'],
  ['patience', '/ˈpeɪʃns/', 'n.', '耐心', 'Patience is the cheapest way to pass an exam.', '耐心是通过考试最便宜的方式。', 'patient(病人/耐心的)', 'CET4'],
  ['curiosity', '/ˌkjʊriˈɑːsəti/', 'n.', '好奇心', 'Read with curiosity, not with fear.', '带着好奇去读，而不是带着恐惧。', 'curious 的名词', 'CET6'],
  ['diligence', '/ˈdɪlɪdʒəns/', 'n.', '勤勉', 'Diligence beats talent when talent sleeps.', '天赋打盹时，勤勉会赢。', undefined, 'CET6'],
  ['accomplish', '/əˈkɑːmplɪʃ/', 'v.', '完成；实现', 'You accomplished more today than you think.', '你今天完成的比想象的多。', 'ac-+compl(满)+-ish', 'CET6'],
];

export const WORDS: Word[] = RAW.map(
  ([word, phonetic, pos, meaning, exampleEn, exampleCn, tip, level], i): Word => ({
    id: `word-${String(i + 1).padStart(2, '0')}`,
    word,
    phonetic,
    pos,
    meaning,
    exampleEn,
    exampleCn,
    tip,
    level: level ?? 'CET4',
  }),
);
