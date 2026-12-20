const { test } = require('node:test');
const assert = require('node:assert/strict');
const { searchTweets } = require('./twitter');

function setup(t) {
  const env = process.env;
  process.env = { ...env, X_MONITOR_PROVIDER: 'blipbird', BLIPBIRD_API_KEY: 'new', TWITTER_API_KEY: 'old' };
  t.after(() => { process.env = env; });
  const post = { id: '42', author: { userName: 'desk' }, text: 'news',
    likeCount: 50, retweetCount: 20, viewCount: 2000 };
  return t.mock.method(globalThis, 'fetch', async () => Response.json({
    tweets: [post, { ...post, id: '43', likeCount: 0 }, { ...post, id: '44', isReply: true }],
    has_next_page: true, next_cursor: 'unused',
  }));
}

test('scheduled topic and blogger searches keep their separate filters', async (t) => {
  const request = setup(t);
  const posts = await searchTweets('AI', 20, { scheduled: true });
  assert.equal(posts.length, 1);
  assert.equal(posts[0].author, 'desk');
  assert.equal(posts[0].url, 'https://x.com/desk/status/42');
  const [address, init] = request.mock.calls[0].arguments;
  const url = new URL(address);
  assert.equal(url.origin + url.pathname, 'https://api.blipbird.com/twitter/tweet/advanced_search');
  assert.equal(url.searchParams.get('queryType'), 'Top');
  assert.equal(init.headers['x-api-key'], 'new');
  assert.equal(init.redirect, 'error');
  const blogger = await searchTweets('from:desk', 10, { scheduled: true, relaxedFilters: true });
  assert.equal(blogger.length, 2);
  assert.equal(request.mock.callCount(), 2);
});

test('manual refresh and missing credentials do not trigger paid reads', async (t) => {
  const request = setup(t);
  assert.deepEqual(await searchTweets('AI'), []);
  delete process.env.BLIPBIRD_API_KEY;
  assert.deepEqual(await searchTweets('AI', 20, { scheduled: true }), []);
  assert.equal(request.mock.callCount(), 0);
});

test('HTTP errors do not trigger a fallback', async (t) => {
  setup(t);
  const request = t.mock.method(globalThis, 'fetch', async () => new Response('', { status: 429 }));
  assert.deepEqual(await searchTweets('AI', 20, { scheduled: true }), []);
  assert.equal(request.mock.callCount(), 1);
});
