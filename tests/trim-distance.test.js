const {test}=require("node:test");
const assert=require("node:assert/strict");
const {parseDistance,rangeForDuration}=require("../src/renderer/scripts/trim-distance");

test("distance offsets handle either edge, both edges, decimals and per-file duration",()=>{
  assert.deepEqual(rangeForDuration(20,parseDistance("5","3")),{range:{start:5,end:17},remaining:12,removed:8});
  assert.deepEqual(rangeForDuration(10,parseDistance("0","3")).range,{start:0,end:7});
  assert.deepEqual(rangeForDuration(10,parseDistance("5","0")).range,{start:5,end:10});
  assert.deepEqual(rangeForDuration(10.12349,parseDistance(".125","0.333")).range,{start:.125,end:9.79});
  for(const input of ["","-1","1e2","Infinity","NaN","1.0001","3600000"])assert.ok(parseDistance(input,"1").error,input);
  assert.ok(parseDistance("0","0").error);
  for(const duration of [NaN,Infinity,0,7,8,8.02])assert.ok(rangeForDuration(duration,parseDistance("5","3")).issue,String(duration));
  assert.equal(rangeForDuration(8.021,parseDistance("5","3")).remaining,.021);
});
