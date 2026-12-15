import test from 'node:test';
import assert from 'node:assert/strict';
import {MockAgent,getGlobalDispatcher,setGlobalDispatcher} from 'undici';
import {readPrivateJson} from '../server/private-json.js';
import {privateStore} from '../server/profiles.js';
import {galaxyHandler} from '../server/galaxy-links.js';
import {compile} from '../build.mjs';

test('Las lecturas internas conservan autenticación, lectura sin caché y ETag sin exponer la marca',async t=>{
 const token='vercel_blob_rw_examplestore_test',reader='test-reader-'+crypto.randomUUID();
 const env=process.env,dispatcher=getGlobalDispatcher(),mock=new MockAgent();
 mock.disableNetConnect();
 setGlobalDispatcher(mock);
 t.after(async()=>{process.env=env;setGlobalDispatcher(dispatcher);await mock.close()});
 process.env={...env,BLOB_READ_WRITE_TOKEN:token,SONEXO_BLOB_READER:reader};
 delete process.env.BLOB_STORE_ID;
 const blob=mock.get('https://examplestore.private.blob.vercel-storage.com');
 const headers={authorization:'Bearer '+token,'x-sonexo-reader':reader,'accept-encoding':'identity'};
 const id='a'.repeat(64),path='/profiles/v1/'+id+'.json?cache=0';
 blob.intercept({path,method:'GET',headers}).reply(200,{revision:2},{headers:{etag:'W/"version"'}});
 assert.deepEqual(await privateStore.load(id),{etag:'"version"',data:{revision:2}});
 blob.intercept({path:'/public-galaxies/v1/gAbCdEf0123_-.json?cache=0',method:'GET',headers}).reply(404);
 const res={setHeader(){},end(s){this.body=s}};
 await galaxyHandler()({method:'GET',query:{id:'gAbCdEf0123_-'}},res);
 assert.equal(res.statusCode,404);
 assert.equal(res.body,'{}');
 assert(!Object.values(compile()).some(value=>String(value).includes(reader)));
 delete process.env.SONEXO_BLOB_READER;
 blob.intercept({path,method:'GET',headers:h=>!h['x-sonexo-reader']&&h.authorization==='Bearer '+token}).reply(404);
 assert.equal(await privateStore.load(id),null);
 mock.assertNoPendingInterceptors();
 for(const invalid of ['https://example.org/private.json','profiles/v1/../x.json','profiles/v1/'+id+'.json?x=1']){
  assert.throws(()=>readPrivateJson(invalid),/Invalid private document path/);
 }
});
