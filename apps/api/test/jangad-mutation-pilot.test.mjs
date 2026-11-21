import test from 'node:test';
import assert from 'node:assert/strict';
import {requireDisposableJangadMutationPilot} from '../src/jangad-mutation-pilot-routes.mjs';

class HttpError extends Error{
 constructor(status,message){super(message);this.status=status;}
}
const testUrl='postgresql://test-only@127.0.0.1:5432/smd_erp_test';
const good={SMD_TEST_MODE:'1',SMD_ENABLE_JANGAD_MUTATION_PILOT:'1',
 DATABASE_URL:testUrl,SMD_TEST_DATABASE_URL:testUrl};
const assertDenied=env=>assert.throws(
 ()=>requireDisposableJangadMutationPilot(env,HttpError),
 error=>error.status===404
);

test('Jangad writes cannot enable in customer or standalone software',()=>{
 assertDenied({});
 assertDenied({SMD_ENABLE_JANGAD_MUTATION_PILOT:'1'});
 assertDenied({SMD_TEST_MODE:'1'});
 assertDenied({SMD_TEST_MODE:'1',SMD_ENABLE_JANGAD_MUTATION_PILOT:'true'});
 assertDenied({SMD_TEST_MODE:'0',SMD_ENABLE_JANGAD_MUTATION_PILOT:'1'});
 assertDenied({...good,SMD_EMBEDDED_MODE:'1'});
 assertDenied({...good,DATABASE_URL:'postgresql://remote.example/smd_erp_test'});
 assertDenied({...good,DATABASE_URL:testUrl+'?host=remote.example',
  SMD_TEST_DATABASE_URL:testUrl+'?host=remote.example'});
 assertDenied({...good,DATABASE_URL:testUrl+'#override',
  SMD_TEST_DATABASE_URL:testUrl+'#override'});
 assertDenied({...good,DATABASE_URL:testUrl,
  SMD_TEST_DATABASE_URL:'postgresql://other@127.0.0.1:5432/smd_erp_test'});
});
test('disposable test mode and explicit pilot flag are both required',()=>{
 assert.doesNotThrow(()=>requireDisposableJangadMutationPilot(good,HttpError));
});
