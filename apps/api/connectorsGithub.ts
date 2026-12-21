import { z } from "zod";
import {
  type Adapter,
  type Evidence,
  bearer,
  request,
  deny,
} from "./connectorsHttp";

const author = z.object({ login: z.string().max(100) }).nullish();
const feedback = z.object({
  id: z.number(),
  user: author,
  body: z.string().nullish(),
  state: z.string().optional(),
});
const issue = z.object({
  number: z.number(),
  title: z.string(),
  state: z.string(),
  user: author,
  body: z.string().nullish(),
  pull_request: z.object({}).optional(),
});
export const github: Adapter = {
  token: /^(github_pat_|ghp_)[A-Za-z0-9_]{20,255}$/,
  target: /^[A-Za-z0-9-]{1,39}\/[A-Za-z0-9_][\w.-]{0,99}#[1-9]\d{0,9}$/,
  async read(token, target) {
    const [repo, n] = target.split("#");
    const load = (path: string) =>
      request("https://api.github.com/" + path, {
        ...bearer(token),
        "User-Agent": "MailOS-Research",
        Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": "2022-11-28",
      });
    // Public repositories can be read without login. Verify the token separately.
    z.object({ login: z.string().min(1) }).parse(await load("user"));
    const route = "repos/" + repo + "/";
    const item = issue.parse(await load(route + "issues/" + n));
    if (item.number !== Number(n)) deny("Resource unavailable");
    const isPR = !!item.pull_request;
    const source =
      "https://github.com/" + repo + (isPR ? "/pull/" : "/issues/") + n;
    const evidence: Evidence[] = [
      {
        title:
          (isPR ? "Pull request" : "Issue") +
          " · " +
          item.state +
          " · " +
          item.title,
        text: (item.user?.login || "Unknown author") + "\n" + (item.body || ""),
        source,
      },
    ];
    async function add(path: string, label: string, anchor: string) {
      const comments = z
        .array(feedback)
        .parse(await load(route + path + "?per_page=10"));
      for (const entry of comments.slice(0, 10)) {
        evidence.push({
          title:
            (entry.user?.login || "Unknown author") +
            " · " +
            (entry.state || label),
          text: entry.body || "",
          source: source + anchor + entry.id,
        });
      }
    }
    await add("issues/" + n + "/comments", "Comment", "#issuecomment-");
    if (isPR) {
      await add("pulls/" + n + "/reviews", "Review", "#pullrequestreview-");
      await add("pulls/" + n + "/comments", "Inline feedback", "#discussion_r");
    }
    return evidence;
  },
};
