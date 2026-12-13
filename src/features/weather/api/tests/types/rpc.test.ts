import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hc, type InferResponseType } from "hono/client";
import type { WeatherApiApp } from "../../app";
import type {
  WeatherApiErrorResponse,
  WeatherDistrictDetailResponse,
  WeatherHealthResponse,
  WeatherOverlayResponse,
} from "../../../contract/schemas";
import type { WeatherService } from "../../../weatherService";

type IsExactEqual<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? (<T>() => T extends B ? 1 : 2) extends <T>() => T extends A ? 1 : 2
      ? true
      : false
    : false;

function assertExactType<T extends true>(proof: T): void {
  assert.equal(proof, true);
}

const rpc = hc<WeatherApiApp>("http://127.0.0.1:8004");

describe("Hono RPC client compile-time parity (hc<WeatherApiApp>)", () => {
  it("preserves exact type equality across Hono routes, contract DTOs, and WeatherService", () => {
    assertExactType<
      IsExactEqual<
        InferResponseType<typeof rpc.api.v1.weather.overlay.$get, 200>,
        WeatherOverlayResponse
      >
    >(true);

    assertExactType<
      IsExactEqual<
        InferResponseType<typeof rpc.api.v1.weather.overlay.$get, 503>,
        WeatherApiErrorResponse
      >
    >(true);

    assertExactType<
      IsExactEqual<
        InferResponseType<(typeof rpc.api.v1.weather.districts)[":pcode"]["$get"], 200>,
        WeatherDistrictDetailResponse
      >
    >(true);

    assertExactType<
      IsExactEqual<
        InferResponseType<(typeof rpc.api.v1.weather.districts)[":pcode"]["$get"], 400>,
        WeatherApiErrorResponse
      >
    >(true);

    assertExactType<
      IsExactEqual<
        InferResponseType<(typeof rpc.api.v1.weather.districts)[":pcode"]["$get"], 404>,
        WeatherApiErrorResponse
      >
    >(true);

    assertExactType<
      IsExactEqual<
        InferResponseType<typeof rpc.api.v1.weather.health.$get, 200>,
        WeatherHealthResponse
      >
    >(true);

    assertExactType<
      IsExactEqual<
        InferResponseType<typeof rpc.api.v1.weather.health.$get, 503>,
        WeatherHealthResponse
      >
    >(true);

    assertExactType<
      IsExactEqual<
        ReturnType<WeatherService["getWeatherOverlay"]>,
        Promise<WeatherOverlayResponse>
      >
    >(true);

    assertExactType<
      IsExactEqual<
        ReturnType<WeatherService["getDistrictWeather"]>,
        Promise<WeatherDistrictDetailResponse>
      >
    >(true);

    assertExactType<
      IsExactEqual<
        ReturnType<WeatherService["getWeatherHealth"]>,
        Promise<WeatherHealthResponse>
      >
    >(true);

    assert.equal(typeof rpc.api.v1.weather.overlay.$get, "function");
  });
});
