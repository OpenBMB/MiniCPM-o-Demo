export default {
  zh: {
    title: '英语陪练',
    description: '选张照片，跟着 AI 认物、学单词、练发音。',
    examples: ['落地灯用英语怎么说？', '能再读慢一点吗？'],
    intro: '看照片，跟着 AI 学英语',
    steps: [
      {
        title: '选一张照片',
        text: '选下方的示例图，或上传自己的照片。可以先从客厅里熟悉的物品开始。',
      },
      {
        title: '看箭头，听发音',
        text: '接通后问「图里的沙发用英语怎么说？」陪练会用箭头指出沙发，读出英文单词。',
      },
      {
        title: '跟读，再试着自己说',
        text: '跟着读一遍，或说「能再读慢一点吗？」点「隐藏箭头」收起箭头和单词，考考自己。',
      },
    ],
    help: '选一张示例图或上传自己的照片。开麦后说出想学的物品，跟着箭头听示范，再读一遍。可以隐藏箭头和单词，试试自己说。',
  },
  en: {
    title: 'English Coach',
    description: 'Explore a photo, learn words and practice pronunciation.',
    examples: ['What do you call that lamp?', 'Can you say it more slowly?'],
    intro: 'Learn English with your AI coach, one photo at a time',
    steps: [
      {
        title: 'Pick a photo',
        text: 'Choose a sample below or upload your own photo. Start with a familiar object in the living room.',
      },
      {
        title: 'Follow the arrow',
        text: 'Ask about an object in the photo. Your coach points to the sofa and pronounces the word.',
      },
      {
        title: 'Say it yourself',
        text: 'Repeat the word or ask your coach to slow down. Tap “Hide arrow” to hide the pointer and word, then try again.',
      },
    ],
    help: 'Choose a sample or upload a photo. Ask about an object, listen and repeat the word. Hide the arrow and label to test yourself.',
  },
};

// 通话语言为英文时教中文。界面语言只决定说明文字的语言。
export const chineseCoach = {
  zh: {
    title: '中文陪练',
    description: '看图学中文，跟着 AI 练习发音和声调。',
    examples: ['How do I say “sofa” in Chinese?', 'Can you say it more slowly?'],
    intro: '用英语提问，跟着 AI 看图学中文',
    steps: [
      {
        title: '选一张照片',
        text: '选下方的示例图，或上传自己的照片。可以从客厅里的沙发开始。',
      },
      {
        title: '看汉字，听发音',
        text: '问 “How do I say sofa in Chinese?” 陪练会指向沙发，标出汉字，用中文读词、造句。',
      },
      {
        title: '跟读，练声调',
        text: '跟读一遍，听陪练用英语讲解发音和声调。点「隐藏箭头」遮住提示，再自己试试。',
      },
    ],
    help: '选一张照片，用英语问图中物品的中文名称。看汉字，听中文词语和例句，再跟读并听英文反馈。隐藏箭头后可以自测。',
  },
  en: {
    title: 'Chinese Coach',
    description: 'Learn Mandarin words from a photo and practice tones.',
    examples: ['How do I say “sofa” in Chinese?', 'Can you say it more slowly?'],
    intro: 'Learn Mandarin from a photo',
    steps: [
      {
        title: 'Pick a photo',
        text: 'Try the living room or upload a photo.',
      },
      {
        title: 'Look and listen',
        text: 'Ask “How do I say sofa in Chinese?” Listen for the word in a Mandarin sentence.',
      },
      {
        title: 'Practice the tones',
        text: 'Repeat for feedback in English. Tap “Hide arrow” to test yourself.',
      },
    ],
    help: 'Ask in English about an object in the photo. Read the characters and listen to a Mandarin example sentence. Repeat the word for feedback on your tones. Hide the arrow to test yourself.',
  },
};
