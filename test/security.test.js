import { test } from "node:test";
import assert from "node:assert/strict";
import {
  isAdminRequest, parseLiveUpdate, cleanUrl, cleanRoom, cleanUser, cleanText, allowMessage, LIMITS
} from "../lib/security.js";

test("admin check accepts only the configured bearer token", ()=>{
  assert.equal(isAdminRequest("Bearer s3cret", "s3cret"), true);
  assert.equal(isAdminRequest("Bearer wrong", "s3cret"), false);
  assert.equal(isAdminRequest("s3cret", "s3cret"), false);
  assert.equal(isAdminRequest(undefined, "s3cret"), false);
});

test("admin check is closed when no token is configured", ()=>{
  assert.equal(isAdminRequest("Bearer ", ""), false);
  assert.equal(isAdminRequest("Bearer anything", ""), false);
});

test("stream URLs must be http(s)", ()=>{
  assert.equal(cleanUrl("https://www.youtube.com/embed/abc"), "https://www.youtube.com/embed/abc");
  assert.equal(cleanUrl(""), "");
  assert.equal(cleanUrl("javascript:alert(1)"), null);
  assert.equal(cleanUrl("data:text/html,<script>alert(1)</script>"), null);
  assert.equal(cleanUrl("not a url"), null);
  assert.equal(cleanUrl("https://x.test/" + "a".repeat(LIMITS.url)), null);
});

test("live update is validated", ()=>{
  assert.deepEqual(parseLiveUpdate({isLive:true, title:" Sunday class ", embedUrl:"https://e.test/v"}).value,
    {isLive:true, title:"Sunday class", hlsUrl:"", embedUrl:"https://e.test/v"});
  assert.equal(parseLiveUpdate({isLive:"yes"}).value.isLive, false);
  assert.ok(parseLiveUpdate({embedUrl:"javascript:alert(1)"}).error);
  assert.ok(parseLiveUpdate({title:"x".repeat(LIMITS.title + 1)}).error);
  assert.ok(parseLiveUpdate(null).value);
});

test("rooms, names and text are bounded", ()=>{
  assert.equal(cleanRoom("lesson:sr-foundations:l1"), "lesson:sr-foundations:l1");
  assert.equal(cleanRoom("channel:general"), "channel:general");
  assert.equal(cleanRoom("<script>"), null);
  assert.equal(cleanRoom(""), null);
  assert.equal(cleanUser("  Ann   Lee "), "Ann Lee");
  assert.equal(cleanUser(""), "Guest");
  assert.equal(cleanUser("x".repeat(100)).length, LIMITS.user);
  assert.equal(cleanText("  hi "), "hi");
  assert.equal(cleanText("   "), null);
  assert.equal(cleanText("x".repeat(LIMITS.text + 1)), null);
});

test("rate limiter allows a burst then blocks until the window passes", ()=>{
  const sent = [];
  for(let i = 0; i < LIMITS.messagesPerWindow; i++) assert.equal(allowMessage(sent, 1000 + i), true);
  assert.equal(allowMessage(sent, 1100), false);
  assert.equal(allowMessage(sent, 1000 + LIMITS.windowMs), true);
});
