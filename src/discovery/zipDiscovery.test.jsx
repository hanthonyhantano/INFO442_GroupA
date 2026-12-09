// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router-dom";
import Shop from "../pages/Shop";
import Farms from "../pages/Farms";
import ZipControl from "../components/ZipControl";
import { NavigationProvider } from "../navigation/NavigationProvider";
import { fetchZipCenter } from "../lib/farmsApi";
import { loadCatalog, visibleCatalog } from "./catalog";
import { fetchZipLocation } from "../lib/zipLocation";

const { farms } = vi.hoisted(() => ({
  farms: [
    { id: 1, name: "Ellensburg Ranch", lat: 47.003, lng: -120.5478, town: "Ellensburg" },
    { id: 2, name: "Seattle Ranch", lat: 47.61, lng: -122.33, town: "Seattle" },
    { id: 3, name: "Address Pending", lat: null, lng: null },
  ],
}));
vi.mock("@react-google-maps/api", () => ({
  useJsApiLoader: () => ({ isLoaded: false, loadError: new Error("Map unavailable") }),
  GoogleMap: () => null, Marker: () => null, Circle: () => null,
}));
vi.mock("../lib/farmsApi", () => ({
  fetchFarmList: async () => farms,
  fetchZipCenter: vi.fn((zip) => fetchZipLocation(zip)),
}));
vi.mock("./catalog", async (importOriginal) => ({
  ...await importOriginal(),
  loadCatalog: vi.fn(),
}));

beforeEach(() => localStorage.clear());
afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});
function mount(page) {
  render(<MemoryRouter><NavigationProvider><ZipControl />{page}</NavigationProvider></MemoryRouter>);
}
async function setZip(user, oldLabel, zip) {
  await user.click(screen.getByRole("button", { name: oldLabel }));
  const input = screen.getByRole("textbox", { name: "Delivery ZIP code" });
  await user.clear(input);
  await user.type(input, zip);
  await user.click(screen.getByRole("button", { name: "Save ZIP" }));
}
function firstFarm() {
  return within(screen.getByRole("list")).getAllByRole("link")[0].textContent;
}

it("reorders by saved ZIP even when the map is unavailable and falls back to A–Z when cleared", async () => {
  const user = userEvent.setup();
  mount(<Farms />);
  await screen.findByRole("link", { name: /Address Pending/ });
  const sort = screen.getByRole("combobox", { name: /Sort/ });
  expect(sort.value).toBe("az");
  expect(screen.getByText("Set your ZIP to sort by distance.")).toBeTruthy();
  expect(firstFarm()).toContain("Address Pending");

  await setZip(user, /Set ZIP/, "98115");
  await screen.findByRole("link", { name: /Seattle Ranch.*MI/ });
  expect(sort.value).toBe("closest");
  expect(firstFarm()).toContain("Seattle Ranch");

  await setZip(user, /98115/, "98926");
  await vi.waitFor(() => expect(firstFarm()).toContain("Ellensburg Ranch"));
  expect(within(screen.getByRole("list")).getAllByRole("link").at(-1).textContent)
    .toContain("Address Pending");

  await user.click(screen.getByRole("button", { name: /98926/ }));
  await user.click(screen.getByRole("button", { name: "Clear" }));
  expect(firstFarm()).toContain("Address Pending");
  expect(sort.value).toBe("az");
});

it("keeps a slow earlier ZIP result from overwriting the current ZIP", async () => {
  const user = userEvent.setup();
  let finishOld;
  fetchZipCenter.mockImplementationOnce(() => new Promise((resolve) => { finishOld = resolve; }));
  mount(<Farms />);
  await setZip(user, /Set ZIP/, "98115");
  await setZip(user, /98115/, "98926");
  await vi.waitFor(() => expect(firstFarm()).toContain("Ellensburg Ranch"));
  await act(() => finishOld({ lat: 47.61, lng: -122.33 }));
  expect(firstFarm()).toContain("Ellensburg Ranch");
});

it("explains an out-of-area ZIP and shows listings again after changing it", async () => {
  const user = userEvent.setup();
  loadCatalog.mockImplementation(async (zip) => ({
    center: await fetchZipLocation(zip),
    farms: [{ ...farms[1], pickup: true }],
    products: [{ id: 1, farm_id: 2, name: "Chuck roast", in_stock: true, price_per_lb: 10 }],
  }));
  mount(<Shop />);
  await setZip(user, /Set ZIP/, "10001");
  expect(await screen.findByText(/do not offer delivery or nearby pickup for ZIP 10001/i)).toBeTruthy();
  await setZip(user, /10001/, "98115");
  expect(await screen.findByRole("heading", { name: "Chuck roast" })).toBeTruthy();
});

it("uses the inventory empty state when there is nearby pickup but no stock", async () => {
  const user = userEvent.setup();
  loadCatalog.mockImplementation(async (zip) => ({
    center: await fetchZipLocation(zip), farms: [{ ...farms[1], pickup: true }], products: [],
  }));
  mount(<Shop />);
  await setZip(user, /Set ZIP/, "98115");
  await vi.waitFor(() => expect(loadCatalog).toHaveBeenLastCalledWith("98115"));
  expect(await screen.findByText(/No cuts available for this selection/)).toBeTruthy();
  expect(screen.queryByText(/change or clear your ZIP/i)).toBeNull();
});

it("honors an explicit delivery ZIP when no coordinates are available", () => {
  const result = visibleCatalog({ farms: [{ id: 1, delivery_zips: ["00000"] }], products: [] }, "00000");
  expect(result.farms[0].offersFulfillment).toBe(true);
});
