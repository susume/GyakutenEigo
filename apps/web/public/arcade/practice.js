// Fixed question order keeps per-item mastery stable across visits.
const groups = [
  [
    ["borrow", "借りる"],
    ["lend", "貸す"],
    ["return", "返す"],
    ["choose", "選ぶ"],
  ],
  [
    ["discover", "発見する"],
    ["collect", "集める"],
    ["protect", "守る"],
    ["decide", "決める"],
  ],
  [
    ["library", "図書館"],
    ["station", "駅"],
    ["hospital", "病院"],
    ["museum", "博物館"],
  ],
  [
    ["expensive", "高い（値段）"],
    ["cheap", "安い"],
    ["heavy", "重い"],
    ["light", "軽い"],
  ],
  [
    ["between", "〜の間に"],
    ["behind", "〜の後ろに"],
    ["under", "〜の下に"],
    ["above", "〜の上方に"],
  ],
  [
    ["yesterday", "昨日"],
    ["tomorrow", "明日"],
    ["last week", "先週"],
    ["next month", "来月"],
  ],
  [
    ["quietly", "静かに"],
    ["quickly", "速く"],
    ["carefully", "注意深く"],
    ["slowly", "ゆっくりと"],
  ],
  [
    ["explore", "探検する"],
    ["create", "作る"],
    ["practice", "練習する"],
    ["improve", "上達する"],
  ],
];
export const practice = {
  title: "English warm-up",
  pace: "balanced",
  goal: 80,
  questions: groups.flatMap((group) =>
    group.map(([word], answer) => ({
      prompt: word,
      answer,
      choices: group.map((pair) => pair[1]),
    })),
  ),
};
