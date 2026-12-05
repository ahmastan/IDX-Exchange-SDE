import { beforeEach, describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useParams } from "react-router-dom";
import PropertyCard from "./PropertyCard";

const PROPERTY = {
  L_ListingID: "123456789",
  L_Address: "1 Main St ",
  L_City: "Irvine",
  L_State: "CA",
  L_Zip: "92618",
  L_SystemPrice: 950000,
  L_Keyword2: 3,
  // mysql2 can return DECIMAL columns as strings
  LM_Dec_3: "2.5",
  LM_Int2_3: 1800,
  L_Photos: ["https://example.com/a.jpg", "https://example.com/b.jpg"],
};

// Stands in for the real detail page so the test can see where the card's
// link led, without fetching anything
function DetailStub() {
  const { id } = useParams();
  return <h1>Detail page for {id}</h1>;
}

function renderCard(property = PROPERTY) {
  return render(
    <MemoryRouter initialEntries={["/"]}>
      <Routes>
        <Route path="/" element={<PropertyCard property={property} />} />
        <Route path="/property/:id" element={<DetailStub />} />
      </Routes>
    </MemoryRouter>
  );
}

let user;

beforeEach(() => {
  user = userEvent.setup();
});

describe("PropertyCard", () => {
  describe("renders property data", () => {
    it("shows the formatted price, beds, baths and sqft", () => {
      renderCard();
      expect(screen.getByText("$950,000")).toBeInTheDocument();
      expect(screen.getByText("3").closest("li")).toHaveTextContent("3 bd");
      expect(screen.getByText("2.5").closest("li")).toHaveTextContent("2.5 ba");
      expect(screen.getByText("1,800").closest("li")).toHaveTextContent("1,800 sqft");
    });

    it("shows the trimmed address and the city, state and zip", () => {
      renderCard();
      expect(screen.getByRole("link", { name: "1 Main St" })).toBeInTheDocument();
      expect(screen.getByText("Irvine, CA 92618")).toBeInTheDocument();
    });

    it("shows the first photo with an alt text naming the address", () => {
      renderCard();
      const img = screen.getByRole("img", { name: /Photo of 1 Main St/ });
      expect(img).toHaveAttribute("src", "https://example.com/a.jpg");
    });

    it("falls back to placeholders when fields are missing", () => {
      renderCard({ L_ListingID: "42", L_Photos: [] });
      expect(screen.getByText("Price unavailable")).toBeInTheDocument();
      expect(screen.getByRole("link", { name: "Address not available" })).toBeInTheDocument();
      expect(screen.getAllByText("—")).toHaveLength(3);
      expect(screen.getByText("No photo available")).toBeInTheDocument();
    });

    it("leaves out the location line when city, state and zip are all blank", () => {
      const { container } = renderCard({ ...PROPERTY, L_City: " ", L_State: null, L_Zip: "" });
      expect(container.querySelector(".property-card__location")).toBeNull();
    });
  });

  describe("navigation", () => {
    it("links to the property's detail page", () => {
      renderCard();
      expect(screen.getByRole("link", { name: "1 Main St" })).toHaveAttribute(
        "href",
        "/property/123456789"
      );
    });

    it("clicking the card's link opens the detail page", async () => {
      renderCard();
      await user.click(screen.getByRole("link", { name: "1 Main St" }));
      expect(screen.getByRole("heading", { name: "Detail page for 123456789" })).toBeInTheDocument();
    });

    it("changing photos or saving a favorite does not navigate", async () => {
      renderCard();
      await user.click(screen.getByRole("button", { name: "Next photo" }));
      await user.click(screen.getByRole("button", { name: "Save 1 Main St to favorites" }));

      expect(screen.queryByRole("heading", { name: /Detail page/ })).toBeNull();
      expect(screen.getByRole("img", { name: /photo 2 of 2/ })).toBeInTheDocument();
      expect(screen.getByRole("button", { name: "Remove 1 Main St from favorites" })).toBeInTheDocument();
    });
  });
});
