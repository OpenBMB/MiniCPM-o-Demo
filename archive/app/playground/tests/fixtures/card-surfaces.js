export const types = [['hint','提示','柔和光晕 · 语义色彩'],['emoji','表情','暖色光场 · 悬浮表情'],['animation','动画','通透光环 · 流动节奏'],['score','比分','夜场氛围 · 聚焦赛况'],['stat','数据','玻璃分区 · 数值层级'],['list','清单','轻盈序号 · 信息分层'],['choice','选择','柔光选中态 · 清晰对比'],['custom','自定义','纸感层次 · 自然排版'],['map','地图','柔和底图 · 悬浮地点']];
export const modes = {normal:'常规内容',long:'长短混排',aliases:'合法字段变体',extreme:'极端长度',empty:'最少字段'};
const detail = '这是一段需要完整保留的说明，包含中文、English、数字 12345，以及不会被截断的补充内容。';
export function fixture(type, mode = 'normal', animation = 'pulse') {
 const normal = {
  hint:{type,tone:'success',title:'一切准备就绪',body:'你的资料已安全保存。\n接下来，专注于你真正关心的事。'},
  emoji:{type,emoji:'🎉',caption:'这一刻，值得庆祝',tone:'warning'},
  animation:{type,name:animation,caption:'正在为你整理思路',tone:'brand'},
  score:{type,title:'欧洲冠军联赛',status:'第 78 分钟',home:{name:'皇家马德里',score:2},away:{name:'曼彻斯特城',score:1},note:'比赛进行中 · 客队刚刚追回一球'},
  stat:{type,title:'今天的健康记录',items:[{label:'步数',value:'8,642'},{label:'活动能量',value:'386 千卡'},{label:'站立时间',value:'9 小时'},{label:'睡眠',value:'7.5 小时'}]},
  list:{type,title:'给周末，留一点期待',rows:[{title:'在公园慢跑',subtitle:'08:30 · 让身体慢慢醒来',trailing:'运动'},{title:'逛一家独立书店',subtitle:'10:00 · 找一本想读的书',trailing:'阅读'},{title:'和朋友喝杯咖啡',subtitle:'14:30 · 街角那家老店',trailing:'放松'}]},
  choice:{type,prompt:'选一种出发的方式',options:[{label:'地铁出行',hint:'约 35 分钟 · 避开拥堵',selected:true},{label:'骑行出发',hint:'约 50 分钟 · 一路看风景'},{label:'乘坐出租车',hint:'约 25 分钟 · 舒适直达'}]},
  custom:{type,title:'把旅行，过成生活',emoji:'✦',tone:'brand',lines:['不急着打卡，先在街边吃一顿早餐。','留一个下午，走进没有计划的小巷。','把喜欢的风景，写成寄给自己的明信片。']},
  map:{type,title:'转角，遇见好咖啡',provider:'amap',markers:[{name:'白日梦咖啡',address:'梧桐街 18 号 · 临街露台',latitude:39.91,longitude:116.4,distanceMeters:320},{name:'山间来信',address:'林荫路 26 号 · 安静小院',latitude:39.92,longitude:116.41,distanceMeters:680},{name:'慢慢咖啡',address:'书院街 6 号',latitude:39.93,longitude:116.42,distanceMeters:920}]}
 }[type];
 if(mode==='normal') return normal;
 if(mode==='empty') return {type};
 if(mode==='aliases') return {
  hint:{type,heading:'字段不同，内容照常可读',message:'这张卡使用 heading 和 message，而不是 title 和 body。',tone:'info'},
  emoji:{type,symbol:'🌿',description:'用 symbol 和 description 也能表达心情'},
  animation:{type,variant:animation,message:'使用 variant / message 的动画卡'},
  score:{type,competition:'城市篮球邀请赛',period:'第四节',home_team:'东城队',home_score:108,awayTeam:'西城队',awayScore:102,summary:'字符串队名和独立比分字段'},
  stat:{type,heading:'字段别名',metrics:[{name:'专注时长',subtitle:'一小时四十分钟'},{key:'阅读记录',description:'今天读完了两章'},{title:'连续打卡',value:0}]},
  list:{type,name:'字段变体清单',entries:['纯字符串项目',{name:'对象字段也不同',description:'name + description + badge',badge:'保留'},{text:'值为零也应显示',value:0}]},
  choice:{type,question:'你的下一步？',choices:['先看看',{name:'继续阅读',description:'用 name / description / recommended',recommended:true}]},
  custom:{type,heading:'一段话，也是一张卡',icon:'✦',content:'这里没有 lines 数组，使用的是 content 字符串。自然换行，完整呈现。'},
  map:{...normal,title:'地图字段 · 可选信息缺省',markers:[{name:'只有名称和坐标',latitude:39.91,longitude:116.4},{latitude:39.92,longitude:116.41}]}
 }[type];
 const n = mode==='extreme'?24:8;
 const long = mode==='extreme'?detail.repeat(12):detail.repeat(2);
 const title = mode==='extreme'?'这是一个非常长的标题，'.repeat(18):'当内容长短不一，信息仍然各得其所';
 const rows = Array.from({length:n},(_,i)=>({title:i%3===0?`第 ${i+1} 项 · ${long}`:`第 ${i+1} 项 · 短内容`,subtitle:i%2?detail:'简短补充',trailing:i%3?'已安排':'这个标签也有很长很长的内容'}));
 return {
  hint:{...normal,title,body:long.repeat(3)},
  emoji:{...normal,emoji:mode==='extreme'?'🎉✨🌿🌈🎈':'🌿',caption:long},
  animation:{...normal,caption:long},
  score:{...normal,title,status:mode==='extreme'?detail:'加时赛 · 第 108 分钟',home:{name:long,score:mode==='extreme'?'12345678901234567890':108},away:{name:'短队名',score:102},note:long},
  stat:{...normal,title,items:rows.map((r,i)=>({label:i%2?r.title:'简短标签',value:i%3?`${i*1234}`:long}))},
  list:{...normal,title,rows},
  choice:{...normal,prompt:title,options:rows.map((r,i)=>({label:r.title,hint:r.subtitle,selected:i===0}))},
  custom:{...normal,title,lines:rows.map(r=>r.title)},
  map:{...normal,title,markers:rows.slice(0,20).map((r,i)=>({name:r.title,address:r.subtitle,latitude:39.9+i*.001,longitude:116.4+i*.001,distanceMeters:i*180}))}
 }[type];
}
