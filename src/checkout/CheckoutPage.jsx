import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { deliveryFeeFor, estimate, groupItems, money, validateCheckout } from "./checkout";
import "./checkout.css";

// submitOrder must atomically validate current prices/stock and save one request
// per farm. It returns { orders: [{ id, farmName, estimatedTotal }] } only on success.
export default function CheckoutPage({
  items,
  loading,
  error,
  submitOrder,
  options = [],
}) {
  const navigate = useNavigate();
  const [contact, setContact] = useState({
    name: "",
    email: "",
    phone: "",
    notes: "",
    address: "",
    zip: "",
  });
  const [errors, setErrors] = useState({});
  const [sending, setSending] = useState(false);
  const [pending, setPending] = useState(null);
  const lock = useRef(false);
  const [fulfillment, setFulfillment] = useState({});
  const [attempted, setAttempted] = useState(false);

  const groups = groupItems(items).map((group) => {
    const option = options.find((farm) => String(farm.id) === String(group.farm.id));
    const choice = fulfillment[group.farm.id];
    const deliveryFee = choice?.method === "delivery" ? deliveryFeeFor(option, contact.zip) : null;
    return { ...group, option, choice, deliveryFee };
  });
  const subtotal = groups.reduce((sum, group) => sum + group.subtotal, 0);
  const deliveryFees = groups.reduce((sum, group) => sum + (group.deliveryFee ?? 0), 0);

  function fulfillmentProblem() {
  if (!options.length) return null;
  if (groups.some(({ choice }) => !choice?.method))
    return "Choose fulfillment for each farm.";
  for (const { option, choice, subtotal, deliveryFee } of groups) {
    if (
      choice.method === "pickup" &&
      (!option?.pickup_enabled ||
        !option.pickup_locations.some(
          (place) => String(place.id) === String(choice.pickupId),
        ))
    )
      return "Choose a pickup location.";
    if (
      choice.method === "delivery" &&
      (!contact.address.trim() ||
        !/^\d{5}$/.test(contact.zip) ||
        subtotal < Number(option?.delivery_minimum ?? 0) ||
        !option?.delivery_enabled ||
        deliveryFee === null)
    )
      return "Check the delivery address, ZIP, and farm minimum.";
  }
  return null;
}

const cartError = attempted && !pending ? fulfillmentProblem() : null;

  async function submit(event) {
    event.preventDefault();
    if (lock.current || !submitOrder) return;
    setAttempted(true);
    const found = pending ? {} : validateCheckout(contact, items);
    setErrors(found);
    if (Object.keys(found).length || (!pending && fulfillmentProblem())) return;
    lock.current = true;
    setSending(true);
    try {
      // Retain the same request ID after a lost response to prevent duplicate orders.
      const payload = pending ?? {
        requestId: crypto.randomUUID(),
        contact: {
          ...contact,
          name: contact.name.trim(),
          email: contact.email.trim(),
        },
        fulfillment,
        items: items.map((item) => ({
          cartItemId: item.id,
          cutId: item.cutId,
          packSizeLb: item.lbsPerPackage,
          quantity: item.quantity,
        })),
      };
      setPending(payload);
      const receipt = await submitOrder(payload);
      if (
        !receipt?.orders?.length ||
        receipt.orders.some(
          (order) =>
            !order.id ||
            !order.farmName ||
            !Number.isFinite(order.estimatedTotal),
        )
      )
        throw new Error("Invalid receipt");
      navigate("/request-sent", { replace: true, state: { receipt } });
    } catch (failure) {
      // A rejected transaction saved nothing, so the shopper can correct it.
      // An unknown network outcome must retry the same request ID.
      if (failure.orderRejected) setPending(null);
      setErrors({
        submit:
          failure.message || "We could not confirm your request. Try again.",
      });
    } finally {
      lock.current = false;
      setSending(false);
    }
  }

  if (loading && !pending) return <p role="status">Loading checkout…</p>;
  if (error && !pending)
    return (
      <p role="alert">
        Your cart could not load. <Link to="/cart">Return to cart</Link>
      </p>
    );
  if (!items.length && !pending)
    return (
      <section className="checkout-page">
        <h1>Your cart is empty</h1>
        <Link to="/shop">Shop beef</Link>
      </section>
    );
  return (
    <section className="checkout-page">
      <Link to="/cart">← Back to cart</Link>
      <h1>Guest checkout</h1>
      <p>No account required. Each farm confirms its request separately.</p>
      <div className="checkout-layout">
        <form onSubmit={submit} noValidate>
          <h2>Your contact information</h2>
          {["name", "email", "phone"].map((key) => (
            <label key={key}>
              {
                {
                  name: "Full name",
                  email: "Email",
                  phone: "Phone (optional)",
                }[key]
              }
              <input
                value={contact[key]}
                type={
                  key === "email" ? "email" : key === "phone" ? "tel" : "text"
                }
                autoComplete={key === "phone" ? "tel" : key}
                disabled={sending || Boolean(pending)}
                required={key !== "phone"}
                aria-invalid={Boolean(errors[key])}
                aria-describedby={errors[key] ? key + "-error" : undefined}
                onChange={(event) =>
                  setContact({ ...contact, [key]: event.target.value })
                }
              />
              {errors[key] && (
                <span id={key + "-error"} className="checkout-error">
                  {errors[key]}
                </span>
              )}
            </label>
          ))}
          <h2>Pickup or delivery</h2>
          {groups.map((group) => {
            const { option, choice = {}, deliveryFee } = group;
            const change = (value) => {
              setFulfillment((prev) => ({
                ...prev,
                [group.farm.id]: { ...prev[group.farm.id], ...value },
              }));
              setErrors(({ submit, ...rest }) => rest);
            };
            return (
              <fieldset
                key={group.farm.id}
                disabled={sending || Boolean(pending)}
              >
                <legend>{group.farm.name}</legend>
                <label>
                  Fulfillment method
                  <select
                    value={choice.method ?? ""}
                    onChange={(event) => change({ method: event.target.value })}
                  >
                    <option value="">Choose pickup or delivery</option>
                    {option?.pickup_enabled && (
                      <option value="pickup">Pickup</option>
                    )}
                    {option?.delivery_enabled && (
                      <option value="delivery">Delivery</option>
                    )}
                  </select>
                </label>
                {choice.method === "pickup" && (
                  <label>
                    Pickup location
                    <select
                      value={choice.pickupId ?? ""}
                      onChange={(event) =>
                        change({ pickupId: event.target.value })
                      }
                    >
                      <option value="">Choose location</option>
                      {(option?.pickup_locations ?? []).map((place) => (
                        <option key={place.id} value={place.id}>
                          {place.name} — {place.address}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                {choice.method === "delivery" && (
                  <p>
                    Delivery minimum:{" "}
                    {money(Number(option?.delivery_minimum ?? 0))}. Delivery fee:{" "}
                    {deliveryFee === null ? "Enter an eligible ZIP" : money(deliveryFee)}
                  </p>
                )}
              </fieldset>
            );
          })}
          {groups.some(({ choice }) => choice?.method === "delivery") && (
            <>
              <label>
                Delivery address
                <input
                  autoComplete="street-address"
                  value={contact.address}
                  disabled={sending || Boolean(pending)}
                  onChange={(event) =>
                    setContact({ ...contact, address: event.target.value })
                  }
                />
              </label>
              <label>
                ZIP code
                <input
                  autoComplete="postal-code"
                  inputMode="numeric"
                  value={contact.zip}
                  disabled={sending || Boolean(pending)}
                  onChange={(event) =>
                    setContact({ ...contact, zip: event.target.value })
                  }
                />
              </label>
            </>
          )}
          <p>
            Final price depends on actual package weights. This is an order
            request, not a payment.
          </p>
          {!submitOrder && (
            <p role="status">
              Order submission is not connected yet. Your cart has not been
              submitted.
            </p>
          )}
          {(cartError || errors.submit) && (
            <p role="alert" className="checkout-error">{cartError || errors.submit}</p>
          )}
          {pending && !sending && (
            <p role="status">
              We could not confirm whether your request was saved. Retry this
              request before making changes to avoid duplicate orders.
            </p>
          )}
          <button
            className="checkout-primary"
            disabled={sending || !submitOrder}
          >
            {sending
              ? "Sending request…"
              : pending
                ? "Retry order request"
                : "Send order request"}
          </button>
        </form>
        <aside className="checkout-summary" aria-label="Order summary">
          <h2>Review your request</h2>
          {groups.map((group) => (
            <section key={group.farm.id}>
              <h3>{group.farm.name}</h3>
              <p>Confirms separately</p>
              <ul>
                {group.items.map((item) => (
                  <li key={item.id}>
                    {item.name} · {item.lbsPerPackage} lb/package × {item.quantity} — {money(estimate(item))}
                  </li>
                ))}
              </ul>
              <p>Estimated subtotal: {money(group.subtotal)}</p>
              {group.deliveryFee !== null && <p>Delivery: {money(group.deliveryFee)}</p>}
            </section>
          ))}
          <strong>Estimated total: {money(subtotal + deliveryFees)}</strong>
        </aside>
      </div>
    </section>
  );
}
