import test from 'node:test';
import assert from 'node:assert/strict';
import {requireDisposableJangadMutationPilot} from '../src/jangad-mutation-pilot-routes.mjs';

class HttpError extends Error{
 constructor(status,message){super(message);this.status=status;}
}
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
 assertDenied({SMD_TEST_MODE:'1',SMD_ENABLE_JANGAD_MUTATION_PILOT:'1',
  SMD_EMBEDDED_MODE:'1'});
});
test('disposable test mode and explicit pilot flag are both required',()=>{
 assert.doesNotThrow(()=>requireDisposableJangadMutationPilot({
  SMD_TEST_MODE:'1',SMD_ENABLE_JANGAD_MUTATION_PILOT:'1'
 },HttpError));
});
