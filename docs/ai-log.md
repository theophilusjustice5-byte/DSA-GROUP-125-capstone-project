# AI log

Every time you give an AI tool a significant prompt, add an entry. Three lines each.
"Nothing was wrong" is allowed, but it is rarely true. Your instructor will read this.

## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

### Prompt 2:
- **What I asked:**
- **What came back:**
- **What was wrong (or "nothing"):**

## Build 3

### Prompt 1: Build 3 prompt (docs/build-3.md)
- **What I asked:** Add the architecture diagrams, booking state machine, Node HTTP router/server, configuration, startup script, and tests.
- **What came back:** A layered architecture document, explicit booking transitions, static-file HTTP server, `/health` route, startup configuration, and `node:test` coverage.
- **What was wrong (or "nothing"):** The first server draft relied on an implicit response/request property for HEAD handling and had redundant error-status logic; both were simplified. Added a regression test proving static requests cannot escape `public/`.


## Build 4

### Prompt 1: Build 4 prompt (docs/build-4.md)
- **What we asked:** We used Claude. We gave it our Build 3 code as a zip and asked it to build Build 4 from the prompt in docs/build-4.md. That prompt lists a publish route but no unpublish route, even though story S04 says publish and unpublish. So we also asked for an unpublish route, and we asked Claude to follow the Build 2 rules for stories S02 to S06.
- **What came back:** A memory repository, an event service and a booking service, a mock payment gateway, and routes for creating events and tiers, publish, unpublish, search, booking, pay and cancel. It also wrote docs/api-examples.md and 41 API tests that start the real server. Two extra files connect the pieces: src/bootstrap.js joins the layers together, and src/http/errorStatus.js turns error codes into HTTP statuses. We ran npm test on our own computer and all 84 tests passed.
- **What was wrong (or "nothing"):** The Build 3 server sent a 400 for every error. Build 4 needs a 404 for not found, a 402 for a declined card and a 409 for sold out or a wrong state change. So one file now decides the status for each error code, and app.js uses it. The prompt also left attendees with no way to find a tier id before booking, so Claude added a route to view one event with its tiers. It added a route to view a booking too, so we can check that a declined booking stays pending. One test had a comment saying nothing was saved, but the test did not check that, so the comment was corrected. Claude also checked the tests by breaking the payment code on purpose three times: it allowed a second payment, let a declined card through, and did not give seats back on cancel. The tests failed each time and passed again once the code was restored. One problem is left for later. There are no locks yet, so two people paying at exactly the same moment could cause trouble. That belongs to Build 5.

### Prompt 2: API documentation page
- **What we asked:** We asked for an openapi.json that describes only the routes we built, and a /docs page that shows it using the Scalar script, with no packages installed.
- **What came back:** public/openapi.json, public/docs.html, a /docs address on the server, and a test that checks the page loads and lists exactly the ten routes. We opened http://localhost:3000/docs and it showed all ten requests, grouped under Events and Bookings.
- **What was wrong (or "nothing"):** The openapi.json file sits in public/ and not in docs/, because the server can only serve files from public/. The page needs internet because the Scalar script loads from a CDN. The grey example answers on the page are only placeholders, so real answers come from Test Request.