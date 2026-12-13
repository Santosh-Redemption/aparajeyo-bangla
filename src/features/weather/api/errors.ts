import type { WeatherErrorCode } from "../contract/enums";
import type { WeatherApiErrorResponse } from "../contract/schemas";

const MESSAGES: Readonly<Record<WeatherErrorCode, string>> = {
  INVALID_DISTRICT: "District code must be a valid 6-character HDX COD-AB v03 ADM2_PCODE (^BD\\d{4}$).",
  DISTRICT_NOT_FOUND: "No Bangladesh district weather summary found for the given ADM2_PCODE.",
  WEATHER_UNAVAILABLE: "Weather forecast snapshot is temporarily unavailable.",
  NOT_FOUND: "Route not found.",
  INTERNAL_ERROR: "Internal server error.",
};

export function errorBody(code: WeatherErrorCode): WeatherApiErrorResponse {
  return {
    error: {
      code,
      message: MESSAGES[code],
    },
  };
}
