import { useMutation, useQueryClient } from "@tanstack/react-query";
import { toast } from "react-hot-toast";
import { updateCurrentUser } from "../../Services/apiAuth";

export function useUpdateUser(){
  const queryClient = useQueryClient();

  const { mutateAsync, isPending: isUpdating} = useMutation({
    mutationFn: updateCurrentUser,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["user"] });
    }
  })

  const updateUser = async (
    userData,
    { onSuccess, onError, successMessage = "User account successfully updated" } = {}
  ) => {
    return toast.promise(
      mutateAsync(userData, { onSuccess, onError }),
      {
        loading: "Saving...",
        success: successMessage,
        error: "Could not save.",
      }
    );
  };

  return { updateUser, isUpdating }
}
