import { useState } from 'react';
import styled from 'styled-components';
import { useCartItem } from './useCartItems';
import { useUser } from '../Authentication/useUser';
import { deleteMultipleCartItems } from '../../Services/apiCart';
import { useDispatch, useSelector } from 'react-redux';
import { checkAllItems, clearCheckedItems } from '../../store';
import { useQueryClient } from '@tanstack/react-query';
import toast from 'react-hot-toast';

const MenuHeading = styled.h2`
  font-weight: 500;
  text-transform: uppercase;
  padding-bottom: 2rem;

  span {
    font-weight: 700;
  }
`;

const Wrapper = styled.div`
  display: flex;
  gap: 15px;
  padding-left: 10px;
  margin-bottom: 10px;

  @media(max-width: 450px){
    font-size: 12px; 
  } 
`

const Input = styled.input`
  width: 18px;
  border: none;
  outline: none;

  @media(max-width: 450px){
    width: 13px;
  } 
`

const SelectAllLabel = styled.label`
  cursor: pointer;
`

const DeleteSelected = styled.button`
  background: none;
  border: none;
  padding: 0;
  font: inherit;
  color: inherit;
  cursor: pointer;

  &:hover{
    text-decoration: underline;
    color: blue;
  }

  &:disabled {
    opacity: 0.5;
    cursor: not-allowed;
  }
`

export default  function CartHeading(){
  const { user } = useUser();
  const { cartItems } = useCartItem();
  const queryClient = useQueryClient();
  const checkedItems = useSelector(state => state.cart.checkedItems)
  const dispatch = useDispatch()
  const [isDeletingSelected, setIsDeletingSelected] = useState(false);

  const cartItemIds = new Set((cartItems || []).map((item) => item.id));
  const activeCheckedIds = checkedItems.filter((id) => cartItemIds.has(id));

  function handleSelectAll(e) {
    if(e.target.checked) {
      const allIds = cartItems?.map(item => item.id) || []
      dispatch(checkAllItems(allIds))
    } else {
      dispatch(clearCheckedItems())
    }
  };

  async function handleDeleteAll() {
    if (activeCheckedIds.length === 0 || isDeletingSelected || !user?.id) return;
    setIsDeletingSelected(true);
    try {
      await deleteMultipleCartItems(user.id, activeCheckedIds);
      dispatch(clearCheckedItems());
      queryClient.invalidateQueries({ queryKey: ['cart'] });
      toast.success('Selected items deleted');
    } catch (error) {
      toast.error(error?.message || 'Failed to delete selected items');
    } finally {
      setIsDeletingSelected(false);
    }
  };

  return(
    <>
      <MenuHeading>Your <span>Cart_</span> ({cartItems?.length}) </MenuHeading>
      <Wrapper>
        { cartItems?.length >= 2 &&
          <>
            <Input
              type="checkbox"
              id="select-all-cart"
              checked={cartItems?.length > 0 && activeCheckedIds.length === cartItems?.length}
              onChange={handleSelectAll}
            />
            <SelectAllLabel htmlFor="select-all-cart">Select all items</SelectAllLabel>
          </>
        }
        { activeCheckedIds?.length < 2 ? null : (
          <>
            <p>|</p>
            <DeleteSelected type="button" onClick={handleDeleteAll} disabled={isDeletingSelected || activeCheckedIds.length === 0}>
              {isDeletingSelected ? 'Deleting...' : `Delete Selected (${activeCheckedIds.length})`}
            </DeleteSelected>
          </>
        )}
      </Wrapper>
    </>
  )
}