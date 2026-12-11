/**
 * get-weather.ts —— 自定义天气查询工具
 *
 * 通过 Open-Meteo 免费接口（无需 API Key）查询指定城市的实时天气与未来 3 天预报，
 * 未传城市时默认查询上海。
 */

import { defineTool, type ToolDefinition } from "@earendil-works/pi-coding-agent";

/** WMO 天气代码对应的中文描述。 */
const WMO_WEATHER_CODES: Record<number, string> = {
  0: "晴",
  1: "大部晴朗",
  2: "局部多云",
  3: "阴",
  45: "雾",
  48: "冻雾",
  51: "毛毛雨",
  53: "中等毛毛雨",
  55: "强毛毛雨",
  61: "小雨",
  63: "中雨",
  65: "大雨",
  66: "冻雨",
  67: "强冻雨",
  71: "小雪",
  73: "中雪",
  75: "大雪",
  77: "雪粒",
  80: "阵雨",
  81: "中阵雨",
  82: "强阵雨",
  85: "阵雪",
  86: "强阵雪",
  95: "雷阵雨",
  96: "雷阵雨伴小冰雹",
  99: "雷阵雨伴大冰雹",
};

function describeWeatherCode(code: number | undefined): string {
  if (code === undefined) return "未知";
  return WMO_WEATHER_CODES[code] ?? `天气代码(${code})`;
}

export const weatherTool: ToolDefinition = defineTool({
  name: "get_weather",
  label: "查询天气",
  description: "查询指定城市的实时天气和未来 3 天预报，未指定城市时默认查询上海。",
  promptSnippet: "get_weather: 查询城市实时天气与未来 3 天预报（默认上海）",
  parameters: {
    type: "object",
    properties: {
      city: {
        type: "string",
        description: "城市名称，例如：上海、Beijing、Tokyo；不传默认查询上海",
      },
    },
    additionalProperties: false,
  } as unknown as ToolDefinition["parameters"],
  async execute(_toolCallId, params, signal) {
    const rawCity = (params as { city?: string } | undefined)?.city?.trim();
    const city = rawCity && rawCity.length > 0 ? rawCity : "上海";

    const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(city)}&count=1&language=zh`;
    const geoRes = await fetch(geoUrl, { signal });
    if (!geoRes.ok) {
      throw new Error(`地理编码接口请求失败: HTTP ${geoRes.status}`);
    }
    const geoData = (await geoRes.json()) as {
      results?: Array<{
        name: string;
        country?: string;
        admin1?: string;
        latitude: number;
        longitude: number;
      }>;
    };

    const place = geoData.results?.[0];
    if (!place) {
      throw new Error(`未找到城市 "${city}" 的位置信息`);
    }

    const forecastUrl =
      `https://api.open-meteo.com/v1/forecast?latitude=${place.latitude}&longitude=${place.longitude}` +
      `&current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m` +
      `&daily=temperature_2m_max,temperature_2m_min,weather_code&timezone=auto&forecast_days=3`;
    const weatherRes = await fetch(forecastUrl, { signal });
    if (!weatherRes.ok) {
      throw new Error(`天气接口请求失败: HTTP ${weatherRes.status}`);
    }
    const weatherData = (await weatherRes.json()) as {
      timezone?: string;
      current?: {
        time: string;
        temperature_2m: number;
        apparent_temperature: number;
        relative_humidity_2m: number;
        weather_code: number;
        wind_speed_10m: number;
      };
      daily?: {
        time: string[];
        temperature_2m_min: number[];
        temperature_2m_max: number[];
        weather_code: number[];
      };
    };

    const locationLabel = [place.country, place.admin1, place.name]
      .filter((part, idx, arr) => Boolean(part) && arr.indexOf(part) === idx)
      .join(" · ");

    const lines: string[] = [`城市: ${locationLabel}`];
    if (weatherData.current) {
      const c = weatherData.current;
      lines.push(
        `当前天气 (${c.time}): ${describeWeatherCode(c.weather_code)}，气温 ${c.temperature_2m}°C（体感 ${c.apparent_temperature}°C），相对湿度 ${c.relative_humidity_2m}%，风速 ${c.wind_speed_10m} km/h`,
      );
    }

    if (weatherData.daily?.time?.length) {
      lines.push("未来 3 天预报:");
      for (let i = 0; i < weatherData.daily.time.length; i++) {
        const date = weatherData.daily.time[i];
        const min = weatherData.daily.temperature_2m_min[i];
        const max = weatherData.daily.temperature_2m_max[i];
        const desc = describeWeatherCode(weatherData.daily.weather_code[i]);
        lines.push(`  - ${date}: ${desc}，${min}°C ~ ${max}°C`);
      }
    }

    return {
      content: [{ type: "text", text: lines.join("\n") }],
      details: undefined,
    };
  },
});
