import supabase from "./supabase";
import toast from "react-hot-toast";

export async function addToCart(productId, userId, quantity, selectedVolume) {
  const sizeString = String(selectedVolume || "");
  const { data: existingCartItem, error: fetchError } = await supabase
    .from('cart')
    .select('*')
    .eq('product_id', productId)
    .eq('user_id', userId)
    .eq('size', sizeString)
    .maybeSingle();

  if (fetchError && fetchError.code !== 'PGRST116') {
    console.error('Error checking cart:', fetchError);
  }

  if (existingCartItem) {
    toast("Product already in cart");
    return existingCartItem;
  }  
  
  const insertPayload = {
    product_id: productId,
    user_id: userId,
    quantity: quantity,
    size: sizeString,
  };

  const { data, error } = await supabase
    .from('cart')
    .insert([insertPayload])
    .select()
    .single();
  
  if (error) throw new Error(error.message);

  return { newItem: data };
}

export async function fetchCartItems(userId) {
  if (!userId) return [];

  const { data, error } = await supabase
    .from('cart')
    .select('*, products (name, image_url, price, available, discount, size)')
    .eq('user_id', userId)
    .order('created_at', { ascending: true });

  if (error) console.error('Error fetching cart items:', error);

  return data;
}

export async function updateCartQuantity(cartItemId, newQuantity) {
  const { data, error } = await supabase
    .from('cart')
    .update({ quantity: newQuantity })
    .eq('id', cartItemId)
    .select()
    .single();

  if (error) {
    console.error("Error updating quantity:", error);
    throw new Error(error.message || "Could not update quantity");
  }

  return data;
}

export async function deleteCartItem(userId, cartItemId) {
  const { data: deleteCartItem, error } = await supabase
    .from("cart")
    .delete()
    .eq("user_id", userId)
    .eq("id", cartItemId)
    .select();

  if (error) throw new Error(error.message);
  return deleteCartItem;
}

export async function deleteMultipleCartItems(userId, cartItemIds) {
  if (!userId || !Array.isArray(cartItemIds) || cartItemIds.length === 0) return [];

  const { data, error } = await supabase
    .from("cart")
    .delete()
    .eq("user_id", userId)
    .in("id", cartItemIds)
    .select();

  if (error) throw new Error(error.message || "Failed to delete selected items");
  return data || [];
}
