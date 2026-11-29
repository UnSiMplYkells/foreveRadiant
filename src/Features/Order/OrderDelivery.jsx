import { useEffect, useState } from "react";
import { useUserDetailed } from "../../Hooks/useUserProfile";
import { useUser } from "../Authentication/useUser";
import { useSelector, useDispatch } from "react-redux";
import { useCartItem } from "../Cart/useCartItems";
import { useCreateOrder } from "./useCreateOrder"; 
import { useNavigate } from "react-router-dom";
import Button from "../../ui/Button";
import toast from "react-hot-toast";
import MiniLoader from "../../ui/MiniLoader";
import { validatePromoCode } from "../../Services/apiPromos";
import { clearCheckedItems, clearPromo } from "../../store";
import { checkoutSchema } from "../../Validation/schemas";
import { getDiscountedPrice, resolveCartItemBasePrice } from "../../utils/pricing";
import styled from "styled-components";

const Container = styled.div`
  max-width: 1200px;
  margin-top: 30px;
`
const MenuHeading = styled.h2`
  font-weight: 500;
  text-transform: uppercase;

  span {
    font-weight: 700;
  }
`;
const Wrapper = styled.div`
  margin-left: 10px;
`
const UserDetails = styled.div`
  width: 80%;
  padding-bottom: 15px;
  font-weight: 500;
  padding-top: 5px;
`
const Name = styled.p`
  text-transform: capitalize;
  padding: 5px 5 0; 
`
const DeliveryDetails = styled.div`
  @media (min-width: 700px) and (max-width: 1000px) {
    display: grid;
    grid-template-areas: 
      "shipping contact"
      "zipcode zipcode";
    gap: 20px;
  }

  @media (min-width: 1000px) {
    display: flex;
    gap: 50px;
  }
`
const ShippingDetails = styled.div`
  width: 100%;

  @media (min-width: 1000px) {
    width: 40%;
  }

  @media (min-width: 700px) and (max-width: 1000px) {
    grid-area: shipping;
    width: 100%;
  }
`
const Select = styled.div`
  padding-top: 10px;
  display: flex;
  gap: 15px;
  align-items: center;
  select{
    padding: 4px;
    outline: none;
    border: none;
    &:focus{
      border: 1px solid red;
    }
  } 

  label{
    font-size: 13px;
  }
`
const Zipcode = styled.div`
  width: 50%;

  @media(max-width: 700px){
    padding-top: 20px;
  }

  @media (min-width: 700px) and (max-width: 1000px) {
    grid-area: zipcode;
    width: 200px;
  }

  @media (min-width: 1000px) {
    width: 20%;
    align-self: center;
  }

  label{
    font-weight: 500;
  }

  div{
    display: flex;
    flex-direction: column;
  }

  input{
    padding: 8px;
    outline: none;
    border: 1px dotted grey;
    margin: 0 0 5px 10px;

    &:focus{
      border: 1px solid red;
    }
  }
`
const ContactInfo = styled.div`
  width: 100%;
  padding-top: 18px;

  @media (min-width: 1000px) {
    width: 40%;
  }

  @media (min-width: 700px) and (max-width: 1000px) {
    grid-area: contact;
    width: 100%;
  }
`
const Wrapper2 = styled.div`
  padding: 10px 0 0 5px;
`
const DetailsInput = styled.div`
  span{
    padding: 4px 12px;
    border: 1px solid red;
    margin-right: 3px;

    &:hover{
      border-color: #f0f0f0;
    }
  }

  textarea, input{
    padding: 8px;
    outline: none;
    border: 1px dotted grey;
    margin: 10px 0 5px 10px;

    &:focus{
      border: 1px solid red;
    }
  }
`
const ToggleInputBtn = styled.button`
  background: none;
  border: none;
  padding: 0;
  font: inherit;
  color: inherit;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  gap: 4px;
`
const StyledButton = styled(Button)`
  width: 150px;
  padding: 18px; 
  margin-top: 20px;
`

export default function  OrderDelivery(){
  const { user } = useUser();
  const { cartItems } = useCartItem();
  const { data: userDetailsItem } = useUserDetailed();
  const { createOrder, isCreatingOrder } = useCreateOrder()
    const fullNameDisplay = user?.user_metadata?.fullName || user?.user_metadata?.full_name;
  const { address_I, phonenumber_I, address_II, phonenumber_II } = userDetailsItem || {}
  const [shippingAddress, setShippingAddress] = useState("")
  const [phoneNumber, setPhoneNumber] = useState("")
  const [newAddress, setNewAddress] = useState("")
  const [newPhoneNumber, setNewPhoneNumber] = useState("")
  const [zipCode, setZipCode] = useState("")
  const [showNewAddress, setShowNewAddress] = useState(false)
  const [showNewPhoneNumber, setShowNewPhoneNumber] = useState(false)
  const [didInitDefaults, setDidInitDefaults] = useState(false)
  const [isSubmittingOrder, setIsSubmittingOrder] = useState(false)
  const totalPrice = useSelector((state) => state.cart.totalAmount);
  const checkedItems = useSelector((state) => state.cart.checkedItems);
  const appliedPromo = useSelector((state) => state.cart.appliedPromo);
  const dispatch = useDispatch();
  const navigate = useNavigate();
  const userEmail = user?.email

  useEffect(() => {
    if (!userDetailsItem || didInitDefaults) return;
    if (userDetailsItem.address_I && !showNewAddress && !shippingAddress) {
      setShippingAddress(userDetailsItem.address_I);
    }
    if (userDetailsItem.phonenumber_I && !showNewPhoneNumber && !phoneNumber) {
      setPhoneNumber(userDetailsItem.phonenumber_I);
    }
    setDidInitDefaults(true);
  }, [userDetailsItem, didInitDefaults, showNewAddress, showNewPhoneNumber, shippingAddress, phoneNumber]);

  function handleToggleNewAddress() {
    setShowNewAddress((prev) => {
      const next = !prev;
      if (next) {
        setShippingAddress("");
      } else {
        setNewAddress("");
        if (address_I) setShippingAddress(address_I);
      }
      return next;
    });
  }

  function handleToggleNewPhoneNumber() {
    setShowNewPhoneNumber((prev) => {
      const next = !prev;
      if (next) {
        setPhoneNumber("");
      } else {
        setNewPhoneNumber("");
        if (phonenumber_I) setPhoneNumber(phonenumber_I);
      }
      return next;
    });
  }

  const checkedCartItems = cartItems?.filter((item) => 
    checkedItems.includes(item.id)
  );

  const shipTo = newAddress || shippingAddress;
  const contactInfo = newPhoneNumber || phoneNumber;

  async function handlePlaceOrder(){
    if (isSubmittingOrder || isCreatingOrder) return;
    setIsSubmittingOrder(true);
    try {
      if (!checkedCartItems || checkedCartItems.length === 0) {
        return toast.error("Please select items to order in your cart");
      }

      if ((!newAddress && !shippingAddress) || (!newPhoneNumber && !phoneNumber)) {
        return toast.error("Please provide both shipping address and contact phone number");
      }

      if (newAddress && shippingAddress) {
        return toast.error("Please use either saved or new address, not both");
      }

      if (newPhoneNumber && phoneNumber) {
        return toast.error("Please use either saved or new phone number, not both");
      }

      const outOfStockItem = checkedCartItems.find(
        (item) => Number(item.products?.available ?? 0) < Number(item.quantity || 1)
      );
      if (outOfStockItem) {
        return toast.error(
          `Insufficient stock for "${outOfStockItem.products?.name || "item"}". Only ${outOfStockItem.products?.available ?? 0} remaining.`
        );
      }

      const subtotal = checkedCartItems.reduce((acc, item) => {
        const rawPrice = resolveCartItemBasePrice(item);
        const unitPrice = getDiscountedPrice(rawPrice, item.products?.discount);
        return acc + unitPrice * (Number(item.quantity) || 1);
      }, 0);

      let validatedPromoCode = null;
      let discountAmount = 0;
      let finalTotalPrice = Math.max(0, Math.round(subtotal * 100) / 100);

      if (appliedPromo?.code) {
        try {
          const verifiedPromo = await validatePromoCode(appliedPromo.code);
          validatedPromoCode = verifiedPromo.code;
          discountAmount = Math.round(((subtotal * verifiedPromo.discountPercent) / 100) * 100) / 100;
          finalTotalPrice = Math.max(0, Math.round((subtotal - discountAmount) * 100) / 100);
          if (finalTotalPrice <= 0) {
            dispatch(clearPromo());
            return toast.error("Promo code cannot reduce order total to ₦0.");
          }
        } catch (promoErr) {
          dispatch(clearPromo());
          return toast.error(promoErr.message || "Your applied promo code is no longer valid.");
        }
      }

      // Strict client-side validation using Zod
      const checkoutData = {
        fullName: fullNameDisplay || "Customer",
        userEmail: userEmail || "",
        shippingAddress: shipTo,
        contactInfo: contactInfo,
        zipCode: zipCode,
        totalPrice: Number(finalTotalPrice || totalPrice),
        items: checkedCartItems.map((item) => {
          const rawPrice = resolveCartItemBasePrice(item);
          return {
            product_id: item.product_id,
            product_name: item.products?.name || "Product",
            quantity: item.quantity,
            price: getDiscountedPrice(rawPrice, item.products?.discount),
            size: item.size,
          };
        }),
      };

      const result = checkoutSchema.safeParse(checkoutData);
      if (!result.success) {
        const firstError = result.error.issues[0]?.message || "Invalid order information";
        return toast.error(firstError);
      }

      const orderDetails = await createOrder({
        cartItemIds: checkedCartItems.map((item) => item.id),
        shippingAddress: result.data.shippingAddress,
        zipCode: result.data.zipCode,
        contact: result.data.contactInfo,
        promoCode: validatedPromoCode,
      });

      if (!orderDetails?.id || !orderDetails?.order_id) {
        throw new Error("Order creation failed on server");
      }

      dispatch(clearPromo());
      dispatch(clearCheckedItems());
      toast.success("Order placed! Proceed to checkout.");
      navigate("/order");
    } catch (error) {
      toast.error(error.message || "Failed to place order");
    } finally {
      setIsSubmittingOrder(false);
    }
  }

  return (
    <Container>
      <MenuHeading>Delivery <span>Details_</span> </MenuHeading>
      <Wrapper>
        <UserDetails>
          <Name>{fullNameDisplay}</Name>
          <p>Selected Address: { newAddress || shippingAddress}</p>
          <p>Selected phone number: { newPhoneNumber || phoneNumber }</p>
          <p>Zipcode: {zipCode}</p>
        </UserDetails>
        <DeliveryDetails>
          <ShippingDetails>
            <h5>Shipping address</h5>
            <Wrapper2>
              <DetailsInput>
                <ToggleInputBtn type="button" onClick={handleToggleNewAddress}>
                  <span>{showNewAddress ? "−" : "+"}</span> {showNewAddress ? "cancel new address" : "add new address"}
                </ToggleInputBtn>
                {showNewAddress && (
                  <textarea
                    id="new shipping address"
                    placeholder="New address"
                    cols="32"
                    rows="3"
                    value={newAddress}
                    onChange={(e)=>setNewAddress(e.target.value)}
                  />
                )}
              </DetailsInput>
              { (userDetailsItem?.address_I || userDetailsItem?.address_II) && (
                <Select>
                  <label htmlFor="address">Choose an address:</label>
                  <select
                    id="address"
                    name="address"
                    value={shippingAddress}
                    onChange={(e) => {
                      setShippingAddress(e.target.value);
                      if (e.target.value) {
                        setNewAddress("");
                        setShowNewAddress(false);
                      }
                    }}
                  >
                    <option value="">-- Select saved address --</option>
                    { address_I && <option value={address_I} >Address 1</option> }
                    { address_II &&<option value={address_II}>Address 2</option> }
                  </select>
                </Select>
              )}
            </Wrapper2>
          </ShippingDetails>
          <Zipcode>
            <div>
              <label htmlFor="zipcode">Zipcode:</label>
              <input
                type="text"
                inputMode="numeric"
                pattern="\d{6}"
                name="zipcode"
                id="zipcode"
                minLength="6"
                maxLength="6"
                placeholder="zip code (6 digits)"
                value={zipCode}
                onChange={(e) => setZipCode(e.target.value)}
                required
              />
            </div>
          </Zipcode>
          <ContactInfo>
            <h5>Contact Info</h5>
            <Wrapper2>
              <DetailsInput>
                <ToggleInputBtn type="button" onClick={handleToggleNewPhoneNumber}>
                  <span>{showNewPhoneNumber ? "−" : "+"}</span> {showNewPhoneNumber ? "cancel new phone number" : "add new phone number"}
                </ToggleInputBtn>
                {showNewPhoneNumber && (
                  <input
                    type="tel"
                    id="new phone number"
                    placeholder="phone number"
                    minLength="11"
                    maxLength="15"
                    value={newPhoneNumber}
                    onChange={(e)=>setNewPhoneNumber(e.target.value)}
                  />
                )}
              </DetailsInput>
              { (userDetailsItem?.phonenumber_I || userDetailsItem?.phonenumber_II) && (
                <Select>
                  <label htmlFor="phone-number">Choose a phone number:</label>
                  <select
                    id="phone-number"
                    name="phone number"
                    value={phoneNumber}
                    onChange={(e) => {
                      setPhoneNumber(e.target.value);
                      if (e.target.value) {
                        setNewPhoneNumber("");
                        setShowNewPhoneNumber(false);
                      }
                    }}
                  >
                    <option value="">-- Select saved phone --</option>
                    { phonenumber_I && <option value={phonenumber_I}>Phone number 1</option>}
                    { phonenumber_II && <option value={phonenumber_II}>Phone number 2</option>}
                  </select>
                </Select>
              )}
            </Wrapper2>
          </ContactInfo>
        </DeliveryDetails>
        <StyledButton size="large" variation="danger" onClick={handlePlaceOrder} disabled={isCreatingOrder || isSubmittingOrder}>{ (isCreatingOrder || isSubmittingOrder) ? <MiniLoader /> : "PLACE ORDER" }</StyledButton>
      </Wrapper>
    </Container>
  )
}
