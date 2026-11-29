import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { login as loginApi } from "../../Services/apiAuth";
import { fetchUserRole } from "../../Services/apiUsers";
import { toast } from "react-hot-toast";

export function useLogin() {
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const { mutate: login, isLoading, isPending } = useMutation({
    mutationFn: async ({ email, password }) => {
      const data = await loginApi({ email, password });
      const role = await fetchUserRole(data?.user?.id);
      return { ...data, role };
    },
    onSuccess: (data) => {
      const userId = data?.user?.id;
      queryClient.setQueryData(["user"], data.user);
      if (userId) {
        queryClient.setQueryData(["userRole", userId], data.role);
      }
      queryClient.invalidateQueries({ queryKey: ["user"] });
      queryClient.invalidateQueries({ queryKey: ["userRole"] });
      toast.success("Welcome back to Forever Radiant!");
      const destination = data.role === "admin" ? "/admin" : "/home";
      setTimeout(() => navigate(destination, { replace: true }), 400);
    },
    onError: (err) => {
      console.error("Login error:", err);
      toast.error(err.message || "Incorrect email or password");
    },
  });

  return { login, isLoading: Boolean(isLoading || isPending) };
}
