# Getting started with IdeaForge

This guide takes you from a fresh clone to your first problem and solution in a few minutes.
No experience with the codebase is needed.

## What you need

- [Node.js](https://nodejs.org) 22.18 or newer (check with `node --version`)
- Git
- A terminal with `curl` (on Windows, use Git Bash or WSL)

## 1. Start the server

```text
git clone https://github.com/existsrarely/ideaforge.git
cd ideaforge
npm start
```

You should see `IdeaForge API listening on http://127.0.0.1:3000`. Leave it running and open a
second terminal in the same folder for the next steps. `npm install` is only needed for
development tasks such as linting.

## 2. Check that it is alive

```bash
API=http://127.0.0.1:3000/api/v1
curl -s http://127.0.0.1:3000/health
```

## 3. Create your account

The response contains a `token`. This command saves it in a variable.

```bash
TOKEN=$(curl -s -X POST $API/auth/register -H "Content-Type: application/json" \
  -d '{"email":"you@example.com","username":"you","password":"change-this-password","displayName":"You"}' \
  | node -pe 'JSON.parse(require("fs").readFileSync(0)).token')
```

Already registered? Send `email` and `password` to `$API/auth/login` instead.

## 4. Post a problem

```bash
curl -s -X POST $API/problems -H "Authorization: Bearer $TOKEN" -H "Content-Type: application/json" \
  -d '{"title":"Bus timings are unpredictable","description":"Students wait a long time because nobody knows when the bus arrives.","affectedPeople":"College students","desiredOutcome":"A reliable arrival estimate","category":"transport","tags":["transit"]}'
```

A good problem says what goes wrong, who it affects and what "better" would look like. Do not
include anyone's private information.

## 5. Discover problems

```bash
curl -s "$API/problems?search=bus&sort=popular"
curl -s "$API/problems?category=transport&status=open"
curl -s $API/tags
```

## 6. Join in

These use problem `1`. Replace the number with the `id` of the problem you want.

```bash
curl -s -X PUT $API/problems/1/vote -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -d '{"value":1}'

curl -s -X POST $API/problems/1/comments -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -d '{"body":"Could GPS from a phone help here?"}'

curl -s -X PUT $API/problems/1/collaborators -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" -d '{"message":"I can build the backend"}'
```

## 7. Share a solution

```bash
curl -s -X POST $API/problems/1/solutions -H "Authorization: Bearer $TOKEN" \
  -H "Content-Type: application/json" \
  -d '{"summary":"A first prototype that estimates arrival times","repositoryUrl":"https://github.com/your-name/your-project"}'
```

## For hackathon teams

1. Sort by `popular` or `discussed` to see what people care about.
2. Read the affected people and desired outcome before choosing.
3. Ask a question in the comments to check your understanding.
4. Join the team list, build, and post your repository as a solution.

## If something goes wrong

| Message            | What to do                                                           |
| ------------------ | -------------------------------------------------------------------- |
| `EADDRINUSE`       | Port 3000 is busy. Start with `PORT=3001 npm start` and change `API` |
| `validation_error` | Read `fields` in the response; it names each problem                 |
| `unauthorized`     | Log in again to get a new token                                      |
| `rate_limited`     | Wait a minute and retry                                              |

Every endpoint is listed in the [API reference](API.md).
