import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hc, type InferResponseType } from "hono/client";
import type { TravelService } from "../../../travelService";
import type {
  TravelPinDetail,
  TravelPinsFeatureCollection,
  TravelSearchResponse,
} from "../../../types";
import type { TravelApiApp } from "../../app";

type IsExactEqual<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? (<T>() => T extends B ? 1 : 2) extends <T>() => T extends A ? 1 : 2
      ? true
      : false
    : false;

function assertExactType<T extends true>(proof: T): void {
  assert.equal(proof, true);
}

const rpc = hc<TravelApiApp>("http://travel.example.test");

describe("Hono RPC client compile-time parity (hc<TravelApiApp>)", () => {
  it("preserves strict route inference matching contract DTOs and TravelService signatures", () => {
    assertExactType<
      IsExactEqual<
        InferResponseType<typeof rpc.api.v1.pins.$get, 200>,
        TravelPinsFeatureCollection
      >
    >(true);

    assertExactType<
      IsExactEqual<
        InferResponseType<(typeof rpc.api.v1.pins.travel)[":id"]["$get"], 200>,
        TravelPinDetail
      >
    >(true);

    assertExactType<
      IsExactEqual<
        InferResponseType<(typeof rpc.api.v1.travel.search)["$get"], 200>,
        TravelSearchResponse
      >
    >(true);

    assertExactType<
      IsExactEqual<
        InferResponseType<
          (typeof rpc.api.v1.pins.travel)[":id"]["view"]["$post"],
          204
        >,
        null
      >
    >(true);

    assertExactType<
      IsExactEqual<
        InferResponseType<typeof rpc.api.v1.travel.health.$get, 200>,
        { status: string; overlay: string }
      >
    >(true);

    assertExactType<
      IsExactEqual<
        ReturnType<TravelService["getTravelPins"]>,
        Promise<TravelPinsFeatureCollection>
      >
    >(true);
    assertExactType<
      IsExactEqual<
        ReturnType<TravelService["getTravelPinDetail"]>,
        Promise<TravelPinDetail>
      >
    >(true);
    assertExactType<
      IsExactEqual<
        ReturnType<TravelService["searchTravelPlaces"]>,
        Promise<TravelSearchResponse>
      >
    >(true);
    assertExactType<
      IsExactEqual<
        ReturnType<TravelService["recordTravelPinView"]>,
        Promise<void>
      >
    >(true);

    assert.equal(typeof rpc.api.v1.pins.$get, "function");
  });
});
