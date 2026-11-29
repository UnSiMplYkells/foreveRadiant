import { useMutation, useQueryClient } from "@tanstack/react-query";
import { verifyPaymentWithServer } from "../Services/apiOrder";
import toast from "react-hot-toast";

/**
 * Verifies payment authoritatively via Edge Function and syncs inventory/order status.
 */
export function useCheckout() {
  const queryClient = useQueryClient();

  const { mutateAsync: executeCheckout, isPending: isCheckingOut } = useMutation({
    mutationFn: ({ orderId, transactionId, txRef }) =>
      verifyPaymentWithServer({ orderId, transactionId, txRef }),
    onSuccess: () => {
      toast.success("Payment verified and inventory updated!");
      queryClient.invalidateQueries({ queryKey: ["products"] });
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      queryClient.invalidateQueries({ queryKey: ["all-orders"] });
    },
    onError: (err) => {
      toast.error(`Checkout failed: ${err.message}`);
    },
  });

  return { executeCheckout, isCheckingOut };
}
