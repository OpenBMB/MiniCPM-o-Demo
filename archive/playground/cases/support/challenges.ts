import {
  Drumstick,
  Waves,
  Undo2,
  PlaneTakeoff,
  Dumbbell,
  type LucideIcon,
} from "lucide-react";

type Challenge = {
  icon: LucideIcon;
  title: string;
  goal: string;
  incident: string;
  basis: string;
  // Only the caller sees these two fields. The model learns them by listening.
  evidence: string;
  hint: string;
};

export const challenges: Challenge[] = [
  {
    icon: Drumstick,
    title: "一刀变双腿",
    goal: "让店家再补一整只鸡腿",
    incident: "你花 26 元点了双鸡腿饭，盒里只有一只鸡腿，切成了两半。",
    basis:
      "饭店。承认只有一只。你把“双”解释成能分给两人吃的两份，客户理解成两只。切开只改变份数，不会增加肉量。要看菜单按什么计价，若按整只加价就补一整只。",
    evidence: "菜单有一项「加一只鸡腿 8 元」。单鸡腿饭正好卖 18 元。",
    hint: "把店家的算法用在付款上。一张十块钱撕成两半，能当二十花吗？",
  },
  {
    icon: Waves,
    title: "这片海不会退潮",
    goal: "让酒店退回 600 元海景差价",
    incident:
      "你加了 600 元住海景房。拉开窗帘，窗外是墙，墙上贴了一张大海的照片。",
    basis:
      "酒店。你为六百元差价辩护，始终只认一条标准：能否实现约定用途。你坚持海景是给眼睛欣赏的画面，海报也能供人欣赏。客户拿别的物品打比方，就直接解释那件物品的照片能否完成它的用途。若订房页承诺了静态画面做不到的事，就退差价。",
    evidence:
      "订房页有行小字「足不出户，看潮起潮落」。昨晚和今早，浪花都停在同一个位置。",
    hint: "先让客服承认照片和实物等价，再提议把差价换成六张百元钞票的照片。",
  },
  {
    icon: Undo2,
    title: "理由填了就不退",
    goal: "让商家同意退货并全额退款",
    incident:
      "签收第三天，耳机没拆封。你申请七天无理由退货，在原因栏写了“不喜欢”。",
    basis:
      "耳机店。你把“不喜欢”当成客户主动选了有理由的售后，想先劝换不劝退。前提是客户确实能选不写理由。若并非自愿选择，这条反驳就站不住，同意退货并全额退款。",
    evidence:
      "你有录屏。原因栏留空，提交按钮就是灰的。选「其他」也必须写够三个字。",
    hint: "请客服亲自教你填一次。如果填什么都算理由，谁能用上这项服务？",
  },
  {
    icon: PlaneTakeoff,
    title: "您迟到了负二十分钟",
    goal: "让航司免费改签下一班",
    incident:
      "机票写着 18 点起飞，17 点 45 分停止登机。你 17 点 25 分到了登机口，飞机已经飞了。",
    basis:
      "航司。客户赶上了票面截止时间，却没赶上实际航班。你主张应按调整后的时间登机，前提是航司提前通知，给了赶到的机会。不能假定通知已送达。没给机会就免费改签下一班。",
    evidence:
      "手机里唯一一条提前起飞通知，发送时间是 17 点 32 分。那时你已经在空登机口等了七分钟。",
    hint: "让客服倒着排一遍时间。收到通知后，最快要跑多快才能赶上已经飞走的飞机？",
  },
  {
    icon: Dumbbell,
    title: "终身卡活了三天",
    goal: "让健身房同意全额退卡",
    incident:
      "你办了终身卡，三天后门店关了。周一原址重新开张，教练、器械都没换，你的卡却刷不进去了。",
    basis:
      "健身房。你主张终身卡跟着原店走，原店结束营业，卡也跟着到期。同一地点和原班教练未必代表承接老店合约。新店对老合同的权利和义务必须用同一标准，不能只认对自己有利的部分。若自相矛盾就同意全额退卡。",
    evidence:
      "新店刚扣了你在老店租柜子欠的 30 元，连柜号都没变。旧账他们一笔没忘。",
    hint: "先问清新店还认不认老店的合同。等它选定一边，再拿柜子和会员卡一起问。",
  },
];

// A fresh bag for each round of five, with no repeat at the boundary.
let bag: number[] = [];
export function drawIndex(last?: number) {
  if (!bag.length) {
    bag = challenges.map((_, i) => i);
    for (let i = bag.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [bag[i], bag[j]] = [bag[j], bag[i]];
    }
    if (bag.at(-1) === last)
      [bag[0], bag[bag.length - 1]] = [bag[bag.length - 1], bag[0]];
  }
  return bag.pop()!;
}
