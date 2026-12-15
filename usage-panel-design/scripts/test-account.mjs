import assert from "node:assert/strict";
import {accountView, acceptsSnapshot, formatRelativeTime, normalizeEnvelope, updateKeyResetState} from "../src/accountUsage.js";
const sample = (usage, sourceId = "A") => normalizeEnvelope({usage, fetchedAtMs:100, sourceId});
for (const payload of [{}, {quota:{}}, {isValid:false}, {status:"invalid",mode:"unrestricted"}, {error:"bad", quota:{remaining:90}}]) {
  const data = sample(payload);
  assert.equal(data.status, "invalid");
  assert.equal(accountView(data).unlimited,false);
  assert.equal(accountView(data).percent,null);
}
const noCap = accountView(sample({mode:"unrestricted",quota:{limit:300,remaining:29}}));
assert.equal(noCap.balance,"不限额");
assert.equal(noCap.percent,null);
const partial = sample({quota:{limit:null, used:10},limit:120,today:{actual_cost:null,cost:1.2}});
assert.equal(partial.today.cost,1.2);
assert.equal(partial.quota.limit,120);
assert.equal(accountView(partial).balance,"未提供");
assert.equal(accountView(partial).percent,null);
const zero = accountView(sample({quota:{limit:100,remaining:0},unit:"CNY"}));
assert.equal(zero.percent,0);
assert.match(zero.balance,/¥0.00/);
const first = updateKeyResetState({},sample({quota:{limit:300,used:248}}),100);
const later = id=>updateKeyResetState(first,sample({quota:{limit:300,used:2}}, id),200);
assert.equal(later("A").lastDetectedAtMs,200);
assert.equal(later("B").lastDetectedAtMs,null);
assert.equal(formatRelativeTime(100,2700100),"45 分钟前");
assert.equal(acceptsSnapshot({revision:5},{revision:4,fetchedAtMs:10000}),false);
assert.equal(acceptsSnapshot({revision:5},{revision:5}),false);
assert.equal(acceptsSnapshot({revision:5},{revision:6}),true);
console.log("Account, quota, currency, freshness, source and revision checks passed");
