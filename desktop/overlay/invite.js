"use strict";
const $ = (id) => document.getElementById(id), waiting = new Map();
let state = { friends: [] }, failure = "";
const make = (tag, props = {}, ...children) => { const node = Object.assign(document.createElement(tag), props); node.append(...children); return node; };
function row(friend) {
  const until = waiting.get(friend.id) || 0, left = Math.ceil((until - Date.now()) / 1000);
  const button = make("button", { textContent: until === Infinity ? "Sending…" : left > 0 ? `Invited · ${left}` : "Invite", disabled: left > 0 || !state.game?.appId });
  button.setAttribute("aria-label", "Invite " + friend.name);
  button.onclick = async () => {
    waiting.set(friend.id, Infinity);
    failure = "";
    draw();
    try { await emberInvite("invite", friend.id); waiting.set(friend.id, Date.now() + 60000); }
    catch (error) {
      failure = String(error).replace(/^Error:.*?Error: /, "");
      const seconds = /in (\d+) seconds/.exec(failure)?.[1];
      if (seconds) waiting.set(friend.id, Date.now() + seconds * 1000); else waiting.delete(friend.id);
    }
    draw();
  };
  const avatar = friend.image ? make("img", { className: "avatar", src: friend.image, alt: "" }) : make("span", { className: "avatar", textContent: friend.name.slice(0, 1).toUpperCase() });
  const status = friend.game ? make("span", { textContent: friend.game }) : make("span", { className: friend.away ? "away" : "idle", textContent: friend.away ? "Away" : "Online in Ember" });
  return make("div", { className: "friend" }, avatar, make("div", { className: "who" }, make("strong", { textContent: friend.name }), status), button);
}
function draw() {
  const query = $("search").value.trim().toLowerCase(), friends = state.friends.filter((friend) => friend.name.toLowerCase().includes(query));
  const groups = [[state.game?.name, friends.filter((f) => f.same)], ["In another game", friends.filter((f) => !f.same && f.game)], ["Online friends", friends.filter((f) => !f.game)]];
  const focused = document.activeElement?.getAttribute("aria-label"), top = $("list").scrollTop;
  $("list").replaceChildren(...groups.filter(([, list]) => list.length).flatMap(([title, list]) => [make("h2", { textContent: title }), ...list.map(row)]));
  if (!friends.length) $("list").append(make("p", { className: "empty", textContent: query ? "No online friends match." : "None of your friends have Ember open right now." }));
  $("list").scrollTop = top;
  if (focused?.startsWith("Invite ")) document.querySelector(`[aria-label="${CSS.escape(focused)}"]`)?.focus();
  $("game").textContent = state.game?.name || "No game running";
  $("note").className = failure ? "error" : "";
  $("note").textContent = failure || (!state.game?.appId ? "Start a Steam game to invite friends." : state.joinable ? "Friends will join your lobby directly." : state.connected ? "No open lobby found yet. The invite will open the game for them." : "Connect Steam in Ember’s settings so invites can lead straight into your lobby.");
}
async function load() { try { state = await emberInvite("state"); } catch (error) { failure = String(error).replace(/^Error:.*?Error: /, ""); } draw(); }
$("close").onclick = () => emberInvite("close");
$("search").oninput = draw;
addEventListener("keydown", (event) => { if (event.key === "Escape") void emberInvite("close"); });
void load();
setInterval(load, 5000);
setInterval(draw, 1000);
