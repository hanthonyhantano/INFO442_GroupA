import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { cuts } from "../discovery/cuts";
import CowDiagram from "../discovery/CowDiagram";
import { CatalogState } from "../discovery/Content";
import { useCatalog } from "../discovery/useCatalog";
import { useCart } from "../cart/CartContext";
function StockItem({ cut }) {
  const { items, addToCart } = useCart();
  const [status, setStatus] = useState("idle");
  useEffect(() => {
    if (status !== "added" && status !== "full") return;
    const timer = setTimeout(() => setStatus("idle"), 2000);
    return () => clearTimeout(timer);
  }, [status]);
  // Every package size of a cut is its own cart row, and they share the stock.
  const inCart = items
    .filter((item) => item.cutId === cut.id)
    .reduce((sum, item) => sum + item.quantity, 0);
  async function add() {
    if (status === "adding") return;
    if (inCart >= cut.available_packages) {
      setStatus("full");
      return;
    }
    setStatus("adding");
    try {
      await addToCart(cut.id, 1);
      setStatus("added");
    } catch (err) {
      console.error("Add to cart failed:", err);
      setStatus("error");
    }
  }
  const message =
    status === "added"
      ? "Added ✓"
      : status === "full"
        ? "All available packages are already in your cart"
        : status === "error"
          ? "Could not add to cart. Try again."
          : "";
  return (
    <li>
      <div>
        <Link to={`/shop/product/${cut.id}`}>{cut.name}</Link>
        <small>
          {cut.farm.name} · ${Number(cut.price_per_lb).toFixed(2)}/lb
        </small>
      </div>
      {cut.available_packages != null && (
        <button onClick={add} disabled={status === "adding"}>
          {status === "adding" ? "Adding…" : status === "added" ? "Added ✓" : "Add"}
        </button>
      )}
      {message && (
        <span className="dc-feedback" role={status === "error" ? "alert" : "status"}>
          {message}
        </span>
      )}
    </li>
  );
}
export default function ExploreCuts() {
  const [params, setParams] = useSearchParams();
  const requestedPart = params.get("part");
  const part = Object.hasOwn(cuts, requestedPart) ? requestedPart : "Chuck";
  function setPart(nextPart) {
    setParams({ part: nextPart }, { replace: true });
  }
  const catalog = useCatalog();
  const items = (catalog.data?.items ?? [])
    .filter((p) => String(p.cut_category).toLowerCase() === part.toLowerCase())
    .sort((a, b) => a.price_per_lb - b.price_per_lb);
  const [description, ...methods] = cuts[part];
  return (
    <article className="dc dc-explorer">
      <header>
        <h1>Pick a part of the cow.</h1>
        <p>
          Select a region to see how to cook it and what’s available nearby.
        </p>
      </header>
      <div className="dc-explore-grid">
        <CowDiagram selected={part} onSelect={setPart} />
        <section>
          <small>Selected</small>
          <h2>{part}</h2>
          <p>{description}</p>
          <div className="dc-tags">
            {methods.map((m) => (
              <span key={m}>{m}</span>
            ))}
          </div>
          <h3>In stock now{catalog.data ? " · " + items.length : ""}</h3>
          <CatalogState catalog={catalog}>
            {items.length ? (
              <ul className="dc-stock">
                {items.map((p) => (
                  <StockItem key={p.id} cut={p} />
                ))}
              </ul>
            ) : (
              <p>
                Nothing from the {part.toLowerCase()} in stock near you right
                now.
              </p>
            )}
          </CatalogState>
        </section>
      </div>
    </article>
  );
}
