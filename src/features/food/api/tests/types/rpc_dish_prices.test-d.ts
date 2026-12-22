import type { hc, InferRequestType, InferResponseType } from "hono/client";
import { expectTypeOf, test } from "vitest";
import type {
  ConfirmDishPriceResponse, CreateDishPriceInput, DishPriceResponse, OwnDishPricesResponse, ReportDishPriceInput,
} from "../../../types";
import type { FoodApiApp } from "../../app";

type Api = ReturnType<typeof hc<FoodApiApp>>["api"]["v1"];

test("the dish price routes take the contract inputs and answer the contract responses (v0.9)", () => {
  type Create = Api["pins"]["food"][":id"]["dish-prices"]["$post"];
  expectTypeOf<InferRequestType<Create>["json"]>().toEqualTypeOf<CreateDishPriceInput>();
  expectTypeOf<InferResponseType<Create, 201>>().toEqualTypeOf<DishPriceResponse>();
  expectTypeOf<InferResponseType<Create, 200>>().toEqualTypeOf<DishPriceResponse>();
  type Prices = Api["food"]["dish-prices"];
  expectTypeOf<InferRequestType<Prices["mine"]["$get"]>["query"]>().toEqualTypeOf<{ place_id: string }>();
  expectTypeOf<InferResponseType<Prices["mine"]["$get"], 200>>().toEqualTypeOf<OwnDishPricesResponse>();
  expectTypeOf<InferResponseType<Prices[":id"]["confirmation"]["$put"], 200>>().toEqualTypeOf<ConfirmDishPriceResponse>();
  expectTypeOf<InferRequestType<Prices[":id"]["reports"]["$post"]>["json"]>().toEqualTypeOf<ReportDishPriceInput>();
});
