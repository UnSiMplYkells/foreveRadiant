import { useMutation, useQueryClient } from "@tanstack/react-query";
import { createVerifiedOrder } from "../../Services/apiOrder";
import toast from "react-hot-toast";

export function useCreateOrder() {
  const queryClient = useQueryClient();

  const { mutateAsync: createOrder, isPending: isCreatingOrder } = useMutation({
    mutationFn: ({ cartItemIds, shippingAddress, zipCode, contact, promoCode }) =>
      createVerifiedOrder({ cartItemIds, shippingAddress, zipCode, contact, promoCode }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["orders"] });
      queryClient.invalidateQueries({ queryKey: ["all-orders"] });
      queryClient.invalidateQueries({ queryKey: ["cart"] });
      // Single success toast is shown by OrderDelivery.jsx after navigation
    },
    onError: (err) => {
      toast.error(err.message || "Could not place order");
    },
  });

  return { createOrder, isCreatingOrder };
}
