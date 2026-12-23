import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createApi} from './http.js';
import {openDatabase,readAccount} from './db.js';
import {loadKey,sealer} from './exchange/bybit-demo.js';
import * as auth from './auth.js';

test('demo account is created from a valid Bybit Demo key and never exposes the secret',async()=>{
  const db=openDatabase(':memory:'); auth.migrateAuth(db);
  const u=auth.register(db,{email:'demo@example.test',name:'Test',password:'test12345'});
  const keys=sealer('test');
  let ok=true;
  const demoFetch=async url=>{
    assert.ok(String(url).startsWith('https://api-demo.bybit.com/v5/account/wallet-balance'));
    return {ok:true,json:async()=>ok?{retCode:0,result:{list:[{totalEquity:'50000.123',totalAvailableBalance:'50000'}]}}:{retCode:10003,retMsg:'API key is invalid.'}};
  };
  const server=createApi({db,keys,demoFetch,fetcher:()=>{throw Error('offline');},webRoot:process.cwd(),port:0});
  const tok=auth.createSession(db,u,{agent:'test',ip:'127.0.0.1'});
  await new Promise((resolve,reject)=>{server.once('error',reject);server.listen(0,'127.0.0.1',resolve);});
  const base=`http://127.0.0.1:${server.address().port}`;
  const req=(method,path,data)=>fetch(base+path,{method,headers:{'x-vitrade':'1','content-type':'application/json',cookie:`${auth.COOKIE}=${tok}`},body:data&&JSON.stringify(data)});
  const form={name:'Demo',mode:'demo',apiKey:'ABCDEFGHIJKL',apiSecret:'SECRETSECRETSECRET123'};
  try {
    const r=await req('POST','/api/accounts',form);
    assert.equal(r.status,200);
    const {id}=await r.json();
    const a=readAccount(db,id);
    assert.equal(a.mode,'demo'); assert.equal(a.initial,'50000.12'); assert.equal(a.demo.keyMask,'ABCD…IJKL');
    assert.deepEqual(loadKey(db,keys,id),{key:'ABCDEFGHIJKL',secret:'SECRETSECRETSECRET123'});
    const state=await (await req('GET','/api/state')).text();
    assert.ok(!state.includes('SECRETSECRETSECRET123')&&!state.includes('ABCDEFGHIJKL'));
    ok=false;
    const bad=await req('POST','/api/accounts',form);
    assert.equal(bad.status,400); assert.match((await bad.json()).error,/не принял ключ/);
  } finally {server.closeAllConnections();await new Promise(r=>server.close(r));db.close();}
});
