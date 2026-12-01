import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation, useParams } from "react-router";

vi.mock("@/components/layout/Navbar", () => ({ default: () => <nav>Navbar</nav> }));
vi.mock("@/components/layout/Footer", () => ({ default: () => <footer>Footer</footer> }));

import {
  FamilyHealthLayout,
  useFamilyBack,
  useFamilyNavigate,
} from "@/components/family/FamilyScreens";

function Screen({
  title,
  parent,
  next,
}: {
  title: string;
  parent: string;
  next?: string;
}) {
  const navigate = useFamilyNavigate();
  const back = useFamilyBack(parent);
  const { pathname } = useLocation();

  return (
    <div>
      <h1>{title}</h1>
      <p data-testid="path">{pathname}</p>
      <button type="button" onClick={back}>
        Back
      </button>
      {next && (
        <button type="button" onClick={() => navigate(next)}>
          Open
        </button>
      )}
    </div>
  );
}

function MemberScreen() {
  const { memberId = "" } = useParams<{ memberId: string }>();
  return (
    <Screen
      title={`Member ${memberId}`}
      parent="/family-health/members"
      next={`/family-health/${memberId}/records`}
    />
  );
}

function SectionScreen() {
  const { memberId = "" } = useParams<{ memberId: string }>();
  return (
    <Screen title={`Records ${memberId}`} parent={`/family-health/${memberId}`} />
  );
}

function renderFamily(initial = "/family-health") {
  return render(
    <MemoryRouter initialEntries={[initial]}>
      <Routes>
        <Route path="/family-health" element={<FamilyHealthLayout />}>
          <Route
            index
            element={
              <Screen
                title="Dashboard"
                parent="/family-health"
                next="/family-health/members"
              />
            }
          />
          <Route
            path="members"
            element={
              <Screen
                title="Members"
                parent="/family-health"
                next="/family-health/member-a"
              />
            }
          />
          <Route path=":memberId" element={<MemberScreen />} />
          <Route path=":memberId/:section" element={<SectionScreen />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

const waitForScreen = (title: string) =>
  waitFor(() => expect(screen.getByRole("heading", { name: title })).toBeInTheDocument());

describe("Family Health navigation history", () => {
  it("walks dashboard → members → member and back without reopening the member", async () => {
    renderFamily();
    await waitForScreen("Dashboard");

    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    await waitForScreen("Members");

    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    await waitForScreen("Member member-a");

    // Back from a profile returns to the members list…
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitForScreen("Members");

    // …and Back again must reach the dashboard, never the profile twice.
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitForScreen("Dashboard");
    expect(screen.queryByRole("heading", { name: "Member member-a" })).toBeNull();
  });

  it("walks member profile → records → back to profile → back to members", async () => {
    renderFamily("/family-health/members");
    await waitForScreen("Members");

    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    await waitForScreen("Member member-a");

    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    await waitForScreen("Records member-a");

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitForScreen("Member member-a");

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitForScreen("Members");
  });

  it("shows the newly opened member after going back", async () => {
    renderFamily("/family-health/members");
    await waitForScreen("Members");

    fireEvent.click(screen.getByRole("button", { name: "Open" }));
    await waitForScreen("Member member-a");
    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitForScreen("Members");

    const next = screen.getByRole("button", { name: "Open" });
    fireEvent.click(next);
    await waitForScreen("Member member-a");
    expect(screen.getByTestId("path")).toHaveTextContent("/family-health/member-a");
  });

  it("replaces to the parent when a screen is opened directly from a URL", async () => {
    renderFamily("/family-health/member-a");

    fireEvent.click(screen.getByRole("button", { name: "Back" }));
    await waitForScreen("Members");
    expect(screen.getByTestId("path")).toHaveTextContent("/family-health/members");
  });
});
