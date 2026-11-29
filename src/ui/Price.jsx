import styled, { css } from "styled-components";
import { useLocation } from "react-router-dom";
import { formatNaira, getDiscountedPrice } from "../utils/pricing";

const Parent = styled.div`
  ${({ $pathname }) =>
    $pathname.startsWith("/productDetails") &&
    css`
      font-size: 2.2rem;
    `}
`;

const Discount = styled.div`
  display: flex;
  align-items: baseline;
  gap: 1.6rem;
  flex-wrap: wrap;

  @media (width < 540px) {
    gap: 0.6rem;

    ${({ $pathname }) =>
      $pathname.startsWith("/productDetails") &&
      css`
        gap: 1.6rem;
      `}
  }

  @media (width < 350px) {
    font-size: 0.8rem;
  }
`;

const AltPrice = styled.div`
  display: flex;
  align-items: baseline;
  gap: 0.6rem;
  font-weight: 600;

  ${({ $pathname }) =>
    $pathname.startsWith("/productDetails") &&
    css`
      gap: 0.8rem;
    `}
`;

const Span = styled.span`
  font-size: 1rem;
  color: ${({ $type }) => ($type === "price" ? "inherit" : "#dc2626")};
  text-decoration: ${({ $discount, $variation }) =>
    !$discount && $variation === "dashed" ? "line-through" : "none"};
  opacity: ${({ $variation }) => ($variation === "dashed" ? 0.65 : 1)};

  ${({ $pathname }) =>
    $pathname.startsWith("/productDetails") &&
    css`
      font-size: 1.25rem;
    `}
`;

export default function Price({ price, discount = 0 }) {
  const { pathname } = useLocation();
  const basePrice = Number(price) || 0;
  const pct = Number(discount) || 0;
  const discountedPrice = getDiscountedPrice(basePrice, pct);

  return (
    <Parent $pathname={pathname}>
      {pct > 0 ? (
        <Discount $pathname={pathname}>
          <AltPrice $pathname={pathname}>
            <h4>{formatNaira(discountedPrice)}</h4>
            <Span $pathname={pathname} $type="price" $variation="dashed">
              {formatNaira(basePrice)}
            </Span>
          </AltPrice>
          <Span $pathname={pathname}>-{pct}%</Span>
        </Discount>
      ) : (
        <h4>{formatNaira(basePrice)}</h4>
      )}
    </Parent>
  );
}
