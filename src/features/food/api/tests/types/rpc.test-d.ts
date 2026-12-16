import { hc, type InferRequestType, type InferResponseType } from "hono/client";
import { expectTypeOf, test } from "vitest";
import type { FoodService } from "../../../foodService";
import type {
  CommunityPostDetail, CommunityPostResponse, CommunityPostsQueryParams, CommunityPostsResponse, CommunityRepliesResponse,
  CommunityReplyResponse, CommunityVoteResponse, ReportCommunityItemInput,
  CreateCommunityPostInput, CreateCommunityReplyInput, UpdateCommunityPostInput, UpdateCommunityReplyInput,
  FoodPinDetail, FoodPinsFeatureCollection, FoodReviewsResponse, SubmitFoodReviewInput, SubmitFoodReviewResponse,
} from "../../../types";
import type { FoodApiApp } from "../../app";

const client = hc<FoodApiApp>("http://food.example.test");

test("the pins route is typed as the contract collection", () => {
  expectTypeOf<InferResponseType<typeof client.api.v1.pins.$get, 200>>().toEqualTypeOf<FoodPinsFeatureCollection>();
});

test("the detail route is typed as the contract detail", () => {
  expectTypeOf<
    InferResponseType<(typeof client.api.v1.pins.food)[":id"]["$get"], 200>
  >().toEqualTypeOf<FoodPinDetail>();
});

type ReviewsRoute = (typeof client.api.v1.pins.food)[":id"]["reviews"];

test("the reviews list route is typed as the contract list", () => {
  expectTypeOf<InferResponseType<ReviewsRoute["$get"], 200>>().toEqualTypeOf<FoodReviewsResponse>();
});

test("the review submission route takes the contract input and answers the contract response", () => {
  expectTypeOf<InferRequestType<ReviewsRoute["$post"]>["json"]>().toEqualTypeOf<SubmitFoodReviewInput>();
  expectTypeOf<InferResponseType<ReviewsRoute["$post"], 201>>().toEqualTypeOf<SubmitFoodReviewResponse>();
  expectTypeOf<InferResponseType<ReviewsRoute["$post"], 200>>().toEqualTypeOf<SubmitFoodReviewResponse>();
});

test("the community list route takes the contract's query and answers the contract list (v0.7)", () => {
  type List = (typeof client.api.v1.food.community.posts)["$get"];
  expectTypeOf<InferResponseType<List, 200>>().toEqualTypeOf<CommunityPostsResponse>();
  // In a URL, limit is text. Mapped, because an intersection never equals a plain object type.
  type Query = { [K in keyof CommunityPostsQueryParams]: K extends "limit" ? string : CommunityPostsQueryParams[K] };
  expectTypeOf<InferRequestType<List>["query"]>().toEqualTypeOf<Query>();
});

test("the community thread routes are typed as the contract's detail and page of replies (v0.7)", () => {
  type Thread = (typeof client.api.v1.food.community.posts)[":id"];
  expectTypeOf<InferResponseType<Thread["$get"], 200>>().toEqualTypeOf<CommunityPostDetail>();
  expectTypeOf<InferResponseType<Thread["replies"]["$get"], 200>>().toEqualTypeOf<CommunityRepliesResponse>();
});

test("the community post route takes the contract input and answers the contract response (v0.7)", () => {
  type Create = (typeof client.api.v1.food.community.posts)["$post"];
  expectTypeOf<InferRequestType<Create>["json"]>().toEqualTypeOf<CreateCommunityPostInput>();
  expectTypeOf<InferResponseType<Create, 201>>().toEqualTypeOf<CommunityPostResponse>();
  expectTypeOf<InferResponseType<Create, 200>>().toEqualTypeOf<CommunityPostResponse>();
});

test("the community reply route takes the contract input and answers the contract response (v0.7)", () => {
  type Create = (typeof client.api.v1.food.community.posts)[":id"]["replies"]["$post"];
  expectTypeOf<InferRequestType<Create>["json"]>().toEqualTypeOf<CreateCommunityReplyInput>();
  expectTypeOf<InferResponseType<Create, 201>>().toEqualTypeOf<CommunityReplyResponse>();
  expectTypeOf<InferResponseType<Create, 200>>().toEqualTypeOf<CommunityReplyResponse>();
});

test("the community edit routes take the contract inputs and answer the contract responses (v0.7)", () => {
  type EditPost = (typeof client.api.v1.food.community.posts)[":id"]["$patch"];
  expectTypeOf<InferRequestType<EditPost>["json"]>().toEqualTypeOf<UpdateCommunityPostInput>();
  expectTypeOf<InferResponseType<EditPost, 200>>().toEqualTypeOf<CommunityPostResponse>();
  type EditReply = (typeof client.api.v1.food.community.replies)[":id"]["$patch"];
  expectTypeOf<InferRequestType<EditReply>["json"]>().toEqualTypeOf<UpdateCommunityReplyInput>();
  expectTypeOf<InferResponseType<EditReply, 200>>().toEqualTypeOf<CommunityReplyResponse>();
});

test("the community vote routes answer the contract response (v0.7)", () => {
  type PostVote = (typeof client.api.v1.food.community.posts)[":id"]["vote"];
  type ReplyVote = (typeof client.api.v1.food.community.replies)[":id"]["vote"];
  expectTypeOf<InferResponseType<PostVote["$put"], 200>>().toEqualTypeOf<CommunityVoteResponse>();
  expectTypeOf<InferResponseType<PostVote["$delete"], 200>>().toEqualTypeOf<CommunityVoteResponse>();
  expectTypeOf<InferResponseType<ReplyVote["$put"], 200>>().toEqualTypeOf<CommunityVoteResponse>();
  expectTypeOf<InferResponseType<ReplyVote["$delete"], 200>>().toEqualTypeOf<CommunityVoteResponse>();
});

test("the client accepts only star ratings 1-5", () => {
  type Submit = FoodService["submitFoodPinReview"];
  expectTypeOf<Parameters<Submit>[1]>().toEqualTypeOf<SubmitFoodReviewInput>();
  // @ts-expect-error 6 is not a FoodReviewRating
  expectTypeOf<Parameters<Submit>[1]>().toMatchTypeOf<{ rating: 6 }>();
});

test("the community report routes take the contract input (v0.7)", () => {
  type PostReport = (typeof client.api.v1.food.community.posts)[":id"]["report"]["$post"];
  type ReplyReport = (typeof client.api.v1.food.community.replies)[":id"]["report"]["$post"];
  expectTypeOf<InferRequestType<PostReport>["json"]>().toEqualTypeOf<ReportCommunityItemInput>();
  expectTypeOf<InferRequestType<ReplyReport>["json"]>().toEqualTypeOf<ReportCommunityItemInput>();
});
