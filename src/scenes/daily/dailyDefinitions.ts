export const dailyDefinitions = {
  zh: {
    get_client_location: {
      name: 'get_client_location',
      description: '按需请求手机当前前台位置。仅用于附近搜索或以当前位置为起点的路线查询。',
      parameters: {
        type: 'object',
        properties: {},
        required: [],
      },
      strict: null,
    },
    get_weather: {
      name: 'get_weather',
      description:
        '通过 WeatherAPI 按城市名查询天气。extensions=base 查实况，all 查从当地今天起的三天预报。',
      parameters: {
        type: 'object',
        properties: {
          city: {
            type: 'string',
            description: '中英文城市名称，如上海或 London。',
          },
          extensions: {
            type: 'string',
            description: 'base 为实时天气，all 为天气预报。',
          },
        },
        required: ['city'],
      },
      strict: null,
    },
    map_search: {
      name: 'map_search',
      description:
        '地图地点与路线工具。搜索地点用 search，搜索用户当前位置附近的地点用 nearby，查询两地路线用 route。成功结果的 cards 字段里是已经组装好的卡片编号，展示时把编号传给 show_card 的 card_id，不要自己拼地图卡片，也不要改成普通文字列表卡片。',
      parameters: {
        type: 'object',
        properties: {
          operation: {
            type: 'string',
            description: 'search、nearby 或 route。',
          },
          query: {
            type: 'string',
            description: 'search/nearby 的地点或类别关键词。',
          },
          city: {
            type: 'string',
            description: '目标城市名。境外地点搜索和按地名规划路线时请填写，例如东京。',
          },
          latitude: {
            type: 'number',
            description: 'nearby 中心纬度，应先调用 get_client_location。',
          },
          longitude: {
            type: 'number',
            description: 'nearby 中心经度，应先调用 get_client_location。',
          },
          radius: {
            type: 'integer',
            description: '附近搜索半径（米），默认 5000。',
          },
          origin: {
            type: 'string',
            description: 'route 起点名称或地址。',
          },
          destination: {
            type: 'string',
            description: 'route 终点名称或地址。',
          },
          origin_latitude: {
            type: 'number',
            description: '可选起点纬度。',
          },
          origin_longitude: {
            type: 'number',
            description: '可选起点经度。',
          },
          destination_latitude: {
            type: 'number',
            description: '可选终点纬度。',
          },
          destination_longitude: {
            type: 'number',
            description: '可选终点经度。',
          },
          mode: {
            type: 'string',
            description: 'driving、walking、transit 或 cycling。',
          },
          limit: {
            type: 'integer',
            description: '最多返回地点数，默认 5，最大 10。',
          },
        },
        required: ['operation'],
      },
      strict: null,
    },
    show_card: {
      name: 'show_card',
      description:
        '在对话中间渲染一个卡片，随后用一句话简要口述结论。默认自己写 card 对象（hint/emoji/animation/score/stat/list/choice/custom 这 8 种）。只有两个例外：get_weather 和 map_search 的返回值里带了现成的卡片编号，展示这两类结果时改传 card_id，不要自己拼天气或地图卡片。',
      parameters: {
        type: 'object',
        properties: {
          card: {
            type: 'object',
            description:
              '自己拼的卡片对象，默认走这个字段。必须含 type，取值之一：hint/emoji/animation/score/stat/list/choice/custom；其余字段依 type 而定。这 8 种没有工具能生成，也没有编号，不要给它们传 card_id。不要写颜色，只能用 tone 字段（neutral/info/success/warning/danger/brand）。示例（比分）：{"type":"score","title":"英超","status":"第78分钟","home":{"name":"曼城","score":2},"away":{"name":"阿森纳","score":1},"note":"哈兰德梅开二度"}',
            properties: {
              type: {
                type: 'string',
                enum: ['hint', 'emoji', 'animation', 'score', 'stat', 'list', 'choice', 'custom'],
              },
            },
            required: ['type'],
          },
          card_id: {
            type: 'string',
            description:
              '只用于 get_weather 和 map_search 返回的卡片编号，形如 w1 或 m1，必须是工具返回过的编号，不要编造。其余 8 种卡片没有编号，不要用这个字段。编号在会话内递增不重复，之前拿到的编号一直可用。',
          },
        },
        required: [],
      },
      strict: null,
    },
  },
  en: {
    get_client_location: {
      name: 'get_client_location',
      description:
        "Request the phone's current foreground location on demand. Use it only for nearby searches or for route queries that start from the current location.",
      parameters: {
        type: 'object',
        properties: {},
        required: [],
      },
      strict: null,
    },
    get_weather: {
      name: 'get_weather',
      description:
        'Query WeatherAPI by city name. extensions=base returns current weather, all returns a three-day forecast starting today in local time.',
      parameters: {
        type: 'object',
        properties: {
          city: {
            type: 'string',
            description: 'City name, e.g. Shanghai or London.',
          },
          extensions: {
            type: 'string',
            description: 'base for live weather, all for the weather forecast.',
          },
        },
        required: ['city'],
      },
      strict: null,
    },
    map_search: {
      name: 'map_search',
      description:
        "Map place and route tool. Use search to find places, nearby to find places near the user's current location, and route to get a route between two places. The cards field of a successful result holds the IDs of ready-made cards; to show one, pass its ID to show_card as card_id. Do not build map cards yourself, and do not turn them into plain text list cards.",
      parameters: {
        type: 'object',
        properties: {
          operation: {
            type: 'string',
            description: 'search, nearby or route.',
          },
          query: {
            type: 'string',
            description: 'Place or category keyword for search/nearby.',
          },
          city: {
            type: 'string',
            description:
              'Target city. Include it for overseas searches and routes by place name, e.g. Tokyo.',
          },
          latitude: {
            type: 'number',
            description: 'Center latitude for nearby; call get_client_location first.',
          },
          longitude: {
            type: 'number',
            description: 'Center longitude for nearby; call get_client_location first.',
          },
          radius: {
            type: 'integer',
            description: 'Nearby search radius in meters, default 5000.',
          },
          origin: {
            type: 'string',
            description: 'Route origin name or address.',
          },
          destination: {
            type: 'string',
            description: 'Route destination name or address.',
          },
          origin_latitude: {
            type: 'number',
            description: 'Optional origin latitude.',
          },
          origin_longitude: {
            type: 'number',
            description: 'Optional origin longitude.',
          },
          destination_latitude: {
            type: 'number',
            description: 'Optional destination latitude.',
          },
          destination_longitude: {
            type: 'number',
            description: 'Optional destination longitude.',
          },
          mode: {
            type: 'string',
            description: 'driving, walking, transit or cycling.',
          },
          limit: {
            type: 'integer',
            description: 'Maximum number of places to return, default 5, at most 10.',
          },
        },
        required: ['operation'],
      },
      strict: null,
    },
    show_card: {
      name: 'show_card',
      description:
        'Render a card in the middle of the conversation, then briefly state the conclusion in one spoken sentence. By default write the card object yourself (one of the 8 types hint/emoji/animation/score/stat/list/choice/custom). There are only two exceptions: the results of get_weather and map_search carry ready-made card IDs; to show those results pass card_id instead, and do not build weather or map cards yourself.',
      parameters: {
        type: 'object',
        properties: {
          card: {
            type: 'object',
            description:
              'A card object you build yourself; this is the default field. It must contain type, one of: hint/emoji/animation/score/stat/list/choice/custom; the other fields depend on type. No tool produces these 8 types and they have no IDs, so do not pass card_id for them. Do not write colors; only use the tone field (neutral/info/success/warning/danger/brand). Example (score): {"type":"score","title":"Premier League","status":"78th minute","home":{"name":"Man City","score":2},"away":{"name":"Arsenal","score":1},"note":"Haaland scores twice"}',
            properties: {
              type: {
                type: 'string',
                enum: ['hint', 'emoji', 'animation', 'score', 'stat', 'list', 'choice', 'custom'],
              },
            },
            required: ['type'],
          },
          card_id: {
            type: 'string',
            description:
              'Only for card IDs returned by get_weather and map_search, such as w1 or m1. It must be an ID a tool has returned; do not make one up. The other 8 card types have no IDs, so do not use this field for them. IDs increase within the session and never repeat, and any ID received earlier stays valid.',
          },
        },
        required: [],
      },
      strict: null,
    },
  },
};
