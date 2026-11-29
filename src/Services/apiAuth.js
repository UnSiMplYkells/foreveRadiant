import supabase from "./supabase"

let lastLogoutTimestamp = 0;

function markIntentionalLogout() {
  lastLogoutTimestamp = Date.now();
}

export function isRecentIntentionalLogout() {
  return Date.now() - lastLogoutTimestamp < 1500;
}

export async function signup({email, fullName, password}){
  const { data, error } = await supabase.auth.signUp({
    email, 
    password, 
    options: {
      data: {
        fullName,
        avatar: "",
      },
    },
  })

  if(error) throw new Error(error.message)

  return data
}

export async function login({email, password}){
  const  { data, error } = await supabase.auth.signInWithPassword({
    email,
    password,
  })

  if(error) throw new Error(error.message)

  return data
}

export async function getCurrentUser(){
  const {data: {session} } = await supabase.auth.getSession()
  if(!session) return null

  const { data, error } = await supabase.auth.getUser()

  if (error) throw new Error(error.message)

  return data?.user || null
}

export async function loginWithOAuth(){

  const  { data, error } = await supabase.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo:  window.location.origin + "/home", // or your specific callback URL
    }
  })

  if(error) throw new Error(error.message)

  return data
}


export async function logout(){
  markIntentionalLogout();
  const { error } = await supabase.auth.signOut()
  if (error) throw new Error(error.message)
}

export async function resetPassword(email) {
  const { data, error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: `${window.location.origin}/account`,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function updateCurrentUser({fullName, avatar, password}){
  // Build the full update payload BEFORE calling the API
  const updateData = {};
  if (password) updateData.password = password;
  if (fullName) updateData.data = { fullName };

  let data;
  if (Object.keys(updateData).length > 0) {
    const res = await supabase.auth.updateUser(updateData);
    if (res.error) throw new Error(res.error.message);
    data = res.data;
  } else {
    const res = await supabase.auth.getUser();
    if (res.error) throw new Error(res.error.message);
    data = res.data;
  }

  if (!avatar) return data;

  const fileExt = avatar?.name?.split(".").pop()?.toLowerCase().replace(/[^a-z0-9]/g, "") || "png";
  const fileName = `${data.user.id}/avatar-${Date.now()}.${fileExt}`;
  const { error: storageError } = await supabase.storage
    .from("avatars")
    .upload(fileName, avatar, {
      cacheControl: "3600",
      contentType: avatar.type || undefined,
      upsert: true,
    });

  if (storageError) throw new Error(storageError.message)

  const avatarUrl = `${import.meta.env.VITE_SUPABASE_STORAGE_URL}/${fileName}`;

  const { data: updatedUser, error: updateError } = await supabase.auth.updateUser({
    data: {
      avatar: { avatar: avatarUrl },
    },
  })

  if (updateError) throw new Error(updateError.message)
  return updatedUser;
}