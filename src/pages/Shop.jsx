import { Link, useSearchParams } from "react-router-dom";
import { useNavigation } from "../navigation/useNavigation";
import { useCatalog } from "../discovery/useCatalog";
import { CutCard, CatalogState } from "../discovery/Content";
export default function Shop() {
  const catalog = useCatalog();
  const { zip } = useNavigation();
  const [params] = useSearchParams();
  const farmId = params.get("farm");
  const items =
    catalog.data?.items.filter(
      (p) => !farmId || String(p.farm_id) === farmId,
    ) ?? [];
  const farm = catalog.data?.farms.find((f) => String(f.id) === farmId);
  const noLocalFarms = zip && catalog.data && (farm
    ? !farm.offersFulfillment
    : !farmId && !catalog.data.farms.some((f) => f.offersFulfillment));
  const farmLabel = farm ? farm.name : "Participating farms";
  return (
    <article className="dc">
      <small>Marketplace</small>
      <h1>{farm ? "Shop " + farm.name : "Shop beef"}</h1>
      <p>Browse available cuts from participating ranches.</p>
      {farmId && <Link to="/shop">See all farms’ cuts →</Link>}
      <CatalogState catalog={catalog}>
        {items.length ? (
          <div className="dc-grid">
            {items.map((p) => (
              <CutCard key={p.id} cut={p} />
            ))}
          </div>
        ) : noLocalFarms ? (
          <p role="status">
            {catalog.data.hasZipLocation
              ? `${farmLabel} do${farm ? "es" : ""} not offer delivery or nearby pickup for ZIP ${zip}.`
              : `We couldn’t locate ZIP ${zip} to check nearby pickup, and ${farm ? "this farm does" : "participating farms do"} not list it for delivery.`}{" "}
            Change or clear your ZIP in the header to see other options.{" "}
            <Link to="/farms">Browse farms</Link>
          </p>
        ) : (
          <p>
            No cuts available for this selection.{" "}
            <Link to="/farms">Browse farms</Link>
          </p>
        )}
      </CatalogState>
    </article>
  );
}
