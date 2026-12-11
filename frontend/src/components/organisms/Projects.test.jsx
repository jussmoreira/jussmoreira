import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";
import i18n from "@/i18n";
import Projects from "@/components/organisms/Projects";

describe("Projects · filtro por área", () => {
  beforeAll(async () => {
    await i18n.changeLanguage("en");
  });

  it("marca All por defecto, filtra y vuelve a mostrar todos al regresar a All", () => {
    render(<Projects />);

    const allBtn = screen.getByRole("button", { name: "All" });
    const mobileBtn = screen.getByRole("button", { name: "Mobile" });

    expect(allBtn).toHaveAttribute("aria-pressed", "true");
    expect(mobileBtn).toHaveAttribute("aria-pressed", "false");
    expect(screen.getAllByRole("article")).toHaveLength(5);

    fireEvent.click(mobileBtn);
    expect(mobileBtn).toHaveAttribute("aria-pressed", "true");
    expect(allBtn).toHaveAttribute("aria-pressed", "false");
    expect(screen.getAllByRole("article")).toHaveLength(3);

    fireEvent.click(allBtn);
    expect(allBtn).toHaveAttribute("aria-pressed", "true");
    expect(screen.getAllByRole("article")).toHaveLength(5);
    screen.getAllByRole("article").forEach((card) => {
      expect(card).not.toHaveClass("reveal");
    });
  });
});
