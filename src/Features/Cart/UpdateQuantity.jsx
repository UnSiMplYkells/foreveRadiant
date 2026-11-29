import styled from "styled-components";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { updateCartQuantity } from "../../Services/apiCart";
import toast from "react-hot-toast";

const CounterContainer = styled.div`
  height: fit-content;
  width: fit-content;
  border-radius: 999px;
  border: 1px solid rgb(49, 49, 49);
  padding: 1px;

  display: flex;
  align-items: center;

`;

const QuantityDisplay = styled.h1`
  margin: 0 12px;
  font-size: 1.3rem;

  @media(max-width: 360px){
    margin: 0 6px;
    font-size: 1.1rem;
  }

  @media(min-width: 360px) and (max-width: 500px){ 
    margin: 0 8px;
  }
`;

const Button = styled.button`
  width: 30px;
  height: 30px;
  cursor: pointer;
  border-radius: 50%;
  background-color: #e0e0e0;
  border: none;
  transition: border 0.2s;

  &:focus {
    border: 1px solid #333; /* Add a 1px border on focus */
    outline: none;
  }

  &:disabled {
    cursor: not-allowed;
    opacity: 0.5;
  }

  @media(max-width: 360px){
    height: 15px;
    width: 15px;
  }

  @media(min-width: 360px) and (max-width: 500px){
    height: 20px;
    width: 20px;
  }
`;

export default function UpdateQuantity({ cartItemId, initialQuantity, available }) {
  const queryClient = useQueryClient();
  const currentQty = Number(initialQuantity) || 1;
  const maxAllowed = Math.min(10, Math.max(0, Number(available ?? 10)));

  const { mutate: updateQuantity, isPending: isUpdating } = useMutation({
    mutationFn: ({ cartItemId, newQuantity }) =>
      updateCartQuantity(cartItemId, newQuantity),
    onSuccess: (updatedItem) => {
      if (updatedItem) {
        queryClient.invalidateQueries({ queryKey: ["cart"] });
        toast.success("Quantity updated");
      }
    },
    onError: (err) => {
      toast.error(err?.message || "Failed to update quantity. Please try again.");
    },
  });

  const increment = () => {
    if (!isUpdating && currentQty < maxAllowed) {
      updateQuantity({ cartItemId, newQuantity: currentQty + 1 });
    }
  };

  const decrement = () => {
    if (!isUpdating && currentQty > 1) {
      updateQuantity({ cartItemId, newQuantity: currentQty - 1 });
    }
  };

  return (
    <CounterContainer>
      <Button onClick={decrement} disabled={isUpdating || currentQty <= 1}>
        -
      </Button>
      <QuantityDisplay>{currentQty}</QuantityDisplay>
      <Button onClick={increment} disabled={isUpdating || currentQty >= maxAllowed}>
        +
      </Button>
    </CounterContainer>
  );
}

