import { useUser } from "../Features/Authentication/useUser";
import { useOrderItems } from "../Features/Order/useOrderItem";
import { useFlutterwave, closePaymentModal } from 'flutterwave-react-v3';
import toast from "react-hot-toast";
import { useCheckout } from "../Hooks/useCheckout";
import styled from "styled-components";
import { useState } from "react";
import { Link } from "react-router-dom";
import Loader from "../ui/Loader";
import { formatNaira, formatSizeLabel, isOrderPaid, shortOrderRef } from "../utils/pricing";

const Header = styled.div`
  display: flex;
  justify-content: space-between;
  
  select{
    outline: none;
    border: none;
    padding: 10px 12px;
  }
`
const MenuHeading = styled.h2`
  font-weight: 500;
  text-transform: uppercase;

  span {
    font-weight: 700;
  }
`
const Wrapper = styled.div`
  width: 100%;
  padding: 15px 0 0 15px;

  display: grid;
  column-gap: 15px; // Adds spacing between grid items
  row-gap: 30px; 

  // Default: 1 column for screens below 900px
  grid-template-columns: repeat(1, 1fr);

  // 2 columns for screens between 900px and 1280px
  @media (min-width: 900px) and (max-width: 1280px) {
    grid-template-columns: repeat(2, 1fr);
  }

  // 3 columns for screens between 1280px and 1440px
  @media (min-width: 1280px) and (max-width: 1440px) {
    grid-template-columns: repeat(3, 1fr);
  }

  // 4 columns for screens 1440px and above
  @media (min-width: 1440px) {
    grid-template-columns: repeat(3, 1fr);
  }
`
const Order = styled.div`
  display: flex;
  flex-direction: column;
  gap: 5px;
  background-color: var(--bg-surface-soft, whitesmoke);
  border: 1px solid var(--border-color, #e5e7eb);
  border-radius: 8px;
  padding: 15px;
`
const OrderDetails = styled.div`
  h5{
    color: grey;
    font-size: 1.3rem;
    @media(max-width: 450px){
      font-size: .86rem;
    }
  }

  p{
    font-weight: 500;
  }
`
const Status = styled.div`
  display: flex;
  gap: 10px;
  div{
    display: flex;
    align-items: center;
    gap: 5px;
  }
`
const StatusIcon = styled.div`
  background-color: red;
  width: 10px;  
  height: 10px;
  border-radius: 100%;
`
const StatusIconPaid = styled.div`
  background-color: green;
  width: 10px;  
  height: 10px;
  border-radius: 100%;
`
const Items = styled.ul`
  padding-left: 15px;
  list-style-type: upper-roman;
  
`
const OrderItems = styled.li`
  display: flex;
  gap: 20px; 
  text-transform: capitalize;
`
const ButtonWrapper = styled.div`
  display: flex;
  justify-content: center;
`
const Button = styled.button`
  font-weight: 600;
  padding: 10px 30px;
  margin-top: 10PX;
  text-transform: uppercase;
  color: white;
  background-color: brown;
  outline: none;
  border:none;

  transition: all .25s ease-in;

  &:hover{
    background-color: rgb(75, 16, 16);
    transform: scale(1.05);
    border-radius: 2px;
  }
`

const EmptyOrdersBox = styled.div`
  margin: 3rem auto;
  max-width: 520px;
  padding: 3.2rem 2.4rem;
  text-align: center;
  background: var(--bg-surface-soft, #f9fafb);
  border: 1px dashed var(--border-color, #d1d5db);
  border-radius: 12px;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 1.2rem;

  h3 {
    margin: 0;
    font-size: 1.7rem;
    font-weight: 700;
    color: var(--text-primary, #111827);
  }

  p {
    margin: 0;
    font-size: 1.35rem;
    color: var(--text-secondary, #6b7280);
  }

  a {
    display: inline-block;
    margin-top: 0.4rem;
    padding: 0.9rem 1.8rem;
    background: var(--color-brown, #7c2d12);
    color: #ffffff !important;
    font-weight: 600;
    font-size: 1.3rem;
    border-radius: 8px;
    text-decoration: none;
    transition: background-color 0.2s ease;

    &:hover {
      background: var(--color-brown-hover, #5c200c);
    }
  }
`

const ProductLink = styled(Link)`
  color: var(--color-brown, #7c2d12);
  font-weight: 600;
  text-decoration: underline;

  &:hover {
    opacity: 0.8;
  }
`

export default function Orders() {
  const { orderItems, isLoading } = useOrderItems();
  const { user } = useUser();
  const fullName = user?.user_metadata?.fullName || user?.user_metadata?.full_name || "Valued Customer";
  const userEmail = user?.email;
  const { executeCheckout, isCheckingOut } = useCheckout();
  const [sorted, setSorted] = useState("all");

  if (isLoading) return <Loader />;

  if (!orderItems || orderItems.length === 0) {
    return (
      <EmptyOrdersBox>
        <h3>No Orders Yet</h3>
        <p>You haven&apos;t placed any orders yet. Discover our botanical formulas to get started.</p>
        <Link to="/collection">Explore Collection &rarr;</Link>
      </EmptyOrdersBox>
    );
  }

  function handleSorted(e) {
    setSorted(e.target.value);
  }

  const filteredOrders = orderItems.filter((order) => {
    const paid = isOrderPaid(order);
    if (sorted === "all" || !sorted) return true;
    if (sorted === "Paid") return paid;
    if (sorted === "Not paid") return !paid;
    return true;
  });

  return (
    <>
      <Header>
        <MenuHeading>Your <span>Orders_</span> </MenuHeading>
        <select value={sorted} onChange={handleSorted} name="sort by status" aria-label="Filter orders by payment status">
          <option value="all">All</option>
          <option value="Paid">Paid</option>
          <option value="Not paid">Not paid</option>
        </select>
      </Header>

      {filteredOrders.length === 0 ? (
        <EmptyOrdersBox>
          <h3>
            {sorted === "Paid"
              ? "No Paid Orders Yet"
              : sorted === "Not paid"
              ? "No Unpaid Orders"
              : "No Orders Found"}
          </h3>
          <p>
            {sorted === "Paid"
              ? "Orders marked as paid will appear here once payment is verified."
              : "No orders match the selected filter."}
          </p>
          <Link to="/collection">Explore Collection &rarr;</Link>
        </EmptyOrdersBox>
      ) : (
        <Wrapper>
          {filteredOrders.map((order, index) => (
            <Order key={order.id}>
              <OrderDetails>
                <h3>Order #{index + 1}</h3>
                <h5 title={order.order_id}>
                  Order Ref: {shortOrderRef(order.order_id, order.created_at)}
                </h5>
                <p>Total Price: {formatNaira(order.total_price)}</p>
                {order.promo_code && Number(order.discount_amount) > 0 && (
                  <p style={{ color: "#16a34a", fontSize: "1.2rem" }}>
                    Promo Applied: {order.promo_code} (-{formatNaira(order.discount_amount)})
                  </p>
                )}
                <Status>
                  <p>Payment:</p> 
                  <div>
                    {isOrderPaid(order) ? (
                      <>
                        <StatusIconPaid />
                        <p style={{ color: "#16a34a", fontWeight: 700 }}>Paid</p>
                      </>
                    ) : (
                      <>
                        <StatusIcon />
                        <p style={{ color: "#dc2626", fontWeight: 700 }}>Awaiting Payment</p>
                      </>
                    )}
                  </div>
                </Status>
                <Status>
                  <p>Fulfillment:</p> 
                  <div>
                    <p style={{ textTransform: "capitalize", fontWeight: 600 }}>
                      {order.status === "not paid" ? "Pending" : (order.status || "Pending")}
                    </p>
                  </div>
                </Status>
              </OrderDetails>
              <div>
                <h4>Items:</h4>
                <Items>
                  {(order.order_items || []).map((item) => (
                    <OrderItem key={item.id} item={item} />
                  ))}
                </Items>
              </div>
              <ButtonWrapper>
                {!isOrderPaid(order) ? (
                  <PayOrderButton
                    order={order}
                    userEmail={userEmail}
                    fullName={fullName}
                    executeCheckout={executeCheckout}
                    isCheckingOut={isCheckingOut}
                  />
                ) : null}
              </ButtonWrapper>
            </Order>
          ))}
        </Wrapper>
      )}
    </>
  );
}

function PayOrderButton({ order, userEmail, fullName, executeCheckout, isCheckingOut }) {
  // Direct Flutterwave integration using deployment environment public key
  const config = {
    public_key: (import.meta.env.VITE_FLUTTERWAVE_KEY || "").trim(),
    tx_ref: `${order?.order_id || "fr"}-${Date.now()}`,
    amount: Number(order?.total_price) || 0,
    currency: "NGN",
    payment_options: "card,mobilemoney,ussd",
    customer: {
      email: userEmail || "customer@foreverradiant.com",
      phone_number: order?.contact || "08000000000",
      name: fullName || "Valued Customer",
    },
    meta: {
      order_id: order?.order_id,
    },
    customizations: {
      title: "Forever Radiant Inc.",
      description: "Payment for ordered items",
      logo: "https://dncqfwbhphbhudkwerlt.supabase.co/storage/v1/object/public/ui-images/logo1.png",
    },
  };

  const handleFlutterPayment = useFlutterwave(config);

  function handlePayNow() {
    if (!config.public_key) {
      toast.error("Payment gateway key is not configured.");
      return;
    }

    handleFlutterPayment({
      callback: async (response) => {
        closePaymentModal();
        if (response.status === "completed" || response.status === "successful") {
          const transactionId = response.transaction_id || response.id;
          if (!transactionId) {
            toast.error("Missing Flutterwave transaction reference. Please contact support if debited.");
            return;
          }
          await executeCheckout({
            orderId: order?.order_id,
            transactionId,
            txRef: response.tx_ref || config.tx_ref,
          });
        }
      },
      onClose: () => {
        toast("Payment cancelled");
      },
    });
  }

  return (
    <Button onClick={handlePayNow} disabled={isCheckingOut}>
      {isCheckingOut ? "Verifying..." : "Pay with Flutterwave"}
    </Button>
  );
} 

function OrderItem({ item }) {
  return(
    <OrderItems>
      <p>
        {item.product_id ? (
          <ProductLink to={`/productDetails/${item.product_id}`}>
            {item.product_name}
          </ProductLink>
        ) : (
          item.product_name
        )}
      </p>
      <p>Quantity: {item.product_quantity}</p>
      <p>Price: {formatNaira(item.product_price)}</p>
      <p>Size: {formatSizeLabel(item.product_size_ml, "-")}</p>
    </OrderItems>
  )
}