import { useContext } from "react";
import { createComponentImplementation } from "@a2ui/react";
import { z } from "zod";
import {
  ArrowRight,
  CircleMinus,
  CirclePlus,
  FileCode2,
  MessageCircleQuestion,
  MessageCircleReply,
  RotateCcw,
} from "lucide-react";
import { pageUrl } from "../lib/routes";
import { Actions, blockProps } from "./shared";

/** Mirrors agent_core.domain.bets.Bet. */
const bet = z.object({
  number: z.number(),
  title: z.string(),
  area: z.string(),
  status: z.string(),
  claim: z.string(),
  objection: z.string(),
  answer: z.string(),
  buys: z.array(z.string()),
  costs: z.array(z.string()),
  wrong_if: z.string(),
  proof: z.array(z.string()),
  workbench: z.string(),
  page: z.number(),
});
type Bet = z.infer<typeof bet>;
const ledger = z.object({ bets: z.array(bet) });

const ordinal = (n: number) => String(n).padStart(2, "0");
const tone = (status: string) => status.toLowerCase().replace(/\s+/g, "-");

function Meta({ item }: { item: Bet }) {
  return (
    <p className="bet-meta">
      <span className="bet-number">Bet {ordinal(item.number)}</span>
      <span>{item.area}</span>
      <span className={"bet-status status-" + tone(item.status)}>{item.status}</span>
    </p>
  );
}

function BetCard({ item }: { item: Bet }) {
  return (
    <article className="card bet">
      <Meta item={item} />
      <h2>{item.title}</h2>
      <p className="bet-claim">{item.claim}</p>
      <div className="bet-dispute">
        <section>
          <h3>
            <MessageCircleQuestion aria-hidden="true" />
            The objection
          </h3>
          <blockquote>{item.objection}</blockquote>
        </section>
        <section>
          <h3>
            <MessageCircleReply aria-hidden="true" />
            The answer
          </h3>
          <p>{item.answer}</p>
        </section>
      </div>
      <div className="bet-ledger">
        <section className="bet-buys">
          <h3>
            <CirclePlus aria-hidden="true" />
            What it buys
          </h3>
          <ul>
            {item.buys.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
        <section className="bet-costs">
          <h3>
            <CircleMinus aria-hidden="true" />
            What it costs
          </h3>
          <ul>
            {item.costs.map((line) => (
              <li key={line}>{line}</li>
            ))}
          </ul>
        </section>
      </div>
      <section className="bet-reversal">
        <h3>
          <RotateCcw aria-hidden="true" />
          We would change our mind if
        </h3>
        <p>{item.wrong_if}</p>
      </section>
      <section className="bet-proof">
        <h3>
          <FileCode2 aria-hidden="true" />
          Read it in the code
        </h3>
        <ul>
          {item.proof.map((path) => (
            <li key={path}>
              <code>{path}</code>
            </li>
          ))}
        </ul>
      </section>
    </article>
  );
}

/**
 * One bet renders as a full decision record. Several render as a ledger whose
 * cards link to each bet's page through the same `open_page` tool as the rail.
 */
export const bets = createComponentImplementation(
  { name: "Bets", schema: blockProps },
  ({ props }) => {
    const items = ledger.parse(props.data).bets;
    const act = useContext(Actions);
    const only = items.length === 1 ? items[0] : undefined;
    if (only) return <BetCard item={only} />;
    return (
      <section className="card bet-list">
        <h2>
          The bets <small>{items.length} opinions, each with its price</small>
        </h2>
        <ol>
          {items.map((item) => (
            <li key={item.number}>
              <article className="bet-tile">
                <Meta item={item} />
                <h3>{item.title}</h3>
                <p>{item.claim}</p>
                <a
                  href={pageUrl(item.workbench, item.page)}
                  aria-label={"Read the argument for " + item.title}
                  onClick={(e) => {
                    if (e.button !== 0 || e.altKey || e.ctrlKey || e.metaKey || e.shiftKey) return;
                    e.preventDefault();
                    void act("open_page", { title: item.workbench, page: item.page });
                  }}
                >
                  Read the argument
                  <ArrowRight aria-hidden="true" />
                </a>
              </article>
            </li>
          ))}
        </ol>
      </section>
    );
  },
);
