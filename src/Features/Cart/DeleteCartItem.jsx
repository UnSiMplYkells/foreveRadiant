import { useUser } from "../Authentication/useUser";
import { GoTrash } from "react-icons/go";
import { useDeleteCartItem } from "./useDeleteCartItem";
import styled from "styled-components";

const DeleteBtn = styled.button`
  background: none;
  border: none;
  cursor: pointer;
  padding: 4px;
  display: flex;
  align-items: center;
  color: inherit;

  & svg {
    width: 28px;
    height: 28px;
    transition: all 0.2s ease-in;

    &:hover {
      transform: scale(1.2);
    }

    @media (max-width: 400px) {
      width: 20px;
      height: 20px;
    }
  }
`;

export default function DeleteItem({ cartItemId }) {
  const { deleteCartItem } = useDeleteCartItem();
  const { user } = useUser();
  const userId = user?.id;

  function handleDelete() {
    deleteCartItem({ userId, cartItemId });
  }

  return (
    <DeleteBtn
      type="button"
      onClick={handleDelete}
      aria-label="Remove item from cart"
    >
      <GoTrash />
    </DeleteBtn>
  );
}
