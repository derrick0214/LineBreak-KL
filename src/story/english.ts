/**
 * data/ 里的中文摘要，画面上用英文。原档不改；少了一句，测试会失败。
 * 这些是摘要的翻译，不是公告原文。原文的链接在公告栏最下面。
 */
const ENGLISH: Record<string, string> = {
  // 公告
  "乘客发帖说 4 个站受影响": "Passengers post that 4 stations are affected",
  "全线恢复，接驳列车和巴士停止": "Full line restored. Shuttle trains and buses stop",
  "72 号列车停在 Pasar Seni": "Train 72 stops at Pasar Seni",
  "乘客说在 Chan Sow Lin 附近遇到事故": "Passengers report an accident near Chan Sow Lin",
  "新闻：Maluri 至 Chan Sow Lin 已有接驳列车，每 8 分钟一班": "News: a shuttle train now runs from Maluri to Chan Sow Lin every 8 minutes",
  "信号故障": "Signal fault",
  "公告：Kelana Jaya 至 Asia Jaya 改为人工驾驶": "Notice: trains driven manually from Kelana Jaya to Asia Jaya",
  "公告：Taman Paramount 至 Asia Jaya 人工驾驶；2 辆巴士预计 10.00am 到": "Notice: trains driven manually from Taman Paramount to Asia Jaya. 2 buses expected at 10.00am",
  "公告：列车在 Taman Jaya 和 Lembah Subang 折返；6 辆巴士，到达时间写 10.07am 至 10.30am": "Notice: trains turn back at Taman Jaya and Lembah Subang. 6 buses, listed as arriving 10.07am to 10.30am",
  "发布时间是估计，介于 10.13am 和 11.06am 之间": "Time of posting is estimated, between 10.13am and 11.06am",
  "媒体声明说 10.00am 已恢复，但 Taman Paramount 至 Asia Jaya 仍是人工驾驶": "Media statement: service restored at 10.00am, but trains still driven manually from Taman Paramount to Asia Jaya",
  "公告仍写列车在 Taman Jaya 和 Lembah Subang 折返": "Notice still says trains turn back at Taman Jaya and Lembah Subang",
  "同样的折返公告": "Same turn-back notice again",
  "恢复，接驳巴士停止": "Service restored. Shuttle buses stop",
  "恢复公告": "Restoration notice",
  // 巴士
  "公告列出 6 个车牌，每个方向 3 辆，每 15 至 20 分钟一班": "the notice lists 6 number plates, 3 each way, every 15 to 20 minutes",
  "先有 2 辆，后来增加到 6 辆，每个方向 3 辆": "2 buses at first, later 6, 3 each way",
  "当天的公告没找到巴士；第二天的公告有 Bangsar 至 KL Sentral 巴士，每 15 至 20 分钟一班": "no buses found in that day's notices. The next day's notice has Bangsar to KL Sentral buses every 15 to 20 minutes",
  "Hang Tuah 至 Pandan Jaya 4 辆；Hang Tuah 至 Cheras 每个方向 2 辆": "4 buses from Hang Tuah to Pandan Jaya, and 2 each way from Hang Tuah to Cheras",
  // 巴士来回时间的根据
  "还没查过车程，纯假设": "Drive time not checked, pure assumption",
  "Taman Jaya 至 Lembah Subang，纯行车来回 36 至 85 分钟": "Taman Jaya to Lembah Subang, 36 to 85 min of driving",
  "Hang Tuah 至 Cheras，纯行车来回 20 至 57 分钟；Hang Tuah 至 Pandan Jaya 还没查": "Hang Tuah to Cheras, 20 to 57 min of driving. Hang Tuah to Pandan Jaya not checked",
};

export const inEnglish = (text: string): string => ENGLISH[text] ?? text;
