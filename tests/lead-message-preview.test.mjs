import test from 'node:test';
import assert from 'node:assert/strict';
import {leadMessagePreviews} from '../server/zip-data-api.mjs';
test('preview queries only visible leads, selects inbound messages and masks removed text',async()=>{
 let query;const db={query:async(sql,values)=>{query={sql,values};return {rows:[{lead_id:'lead1',id:'msg1',encrypted_payload:{text:'Consulta del cliente'},created_at:'2026-12-03T19:00:00Z'},{lead_id:'lead2',id:'msg2',encrypted_payload:{text:'Texto que no se debe mostrar',deletedAt:'today'},created_at:'2026-12-03T19:01:00Z'}]};}};
 assert.equal((await leadMessagePreviews(db,()=>assert.fail('No decrypt without visible leads'),[])).size,0);assert.equal(query,undefined);
 const p=await leadMessagePreviews(db,async(bucket,id,data)=>{assert.equal(bucket,'wa-message');return data;},['lead1','lead2']);
 assert.deepEqual(query.values,[['lead1','lead2']]);assert.match(query.sql,/m.direction='in'/);assert.match(query.sql,/m.created_at DESC,m.id DESC/);assert.equal(p.get('lead1').text,'Consulta del cliente');assert.equal(p.get('lead2').text,'Mensaje eliminado por Administración');assert.ok(!JSON.stringify([...p]).includes('Texto que'));
});
