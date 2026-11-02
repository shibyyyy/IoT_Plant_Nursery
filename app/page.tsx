// app/page.tsx
'use client';

import React, { useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { createClient } from '@supabase/supabase-js';
import bcrypt from 'bcryptjs';

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || '';
const supabase = createClient(supabaseUrl, supabaseKey);

export default function LandingPage() {
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState('');

  const [staffLoading, setStaffLoading] = useState(false);
  const [staffMessage, setStaffMessage] = useState('');

  // Function to create the hashed admin account in UserAcc
  const handleCreateAdmin = async () => {
    setLoading(true);
    setMessage('');

    try {
      const salt = bcrypt.genSaltSync(10);
      const hashedPassword = bcrypt.hashSync('admin123', salt);

      const { data: existingUser } = await supabase
        .from('UserAcc')
        .select('*')
        .eq('username', 'admin')
        .single();

      if (existingUser) {
        setMessage('Admin account already exists in UserAcc!');
        setLoading(false);
        return;
      }

      const { error } = await supabase
        .from('UserAcc')
        .insert([
          {
            username: 'admin',
            email: 'admin@sproutly.com',
            password: hashedPassword,
            role: 'Administrator',
            status: 'Active'
          }
        ]);

      if (error) {
        console.error('Supabase insert error:', error);
        setMessage(`Error: ${error.message}`);
      } else {
        setMessage('Success! Admin account created (Username: admin | Password: admin123)');
      }
    } catch (err: any) {
      console.error('Unexpected error:', err);
      setMessage(`Unexpected error: ${err.message || err}`);
    } finally {
      setLoading(false);
    }
  };

  // Function to create the hashed sample staff account in UserAcc
  const handleCreateStaff = async () => {
    setStaffLoading(true);
    setStaffMessage('');

    try {
      const salt = bcrypt.genSaltSync(10);
      const hashedPassword = bcrypt.hashSync('staff123', salt);

      const { data: existingUser } = await supabase
        .from('UserAcc')
        .select('*')
        .eq('username', 'staff')
        .single();

      if (existingUser) {
        setStaffMessage('Staff account already exists in UserAcc!');
        setStaffLoading(false);
        return;
      }

      const { error } = await supabase
        .from('UserAcc')
        .insert([
          {
            username: 'staff',
            email: 'staff@sproutly.com',
            password: hashedPassword,
            role: 'Staff', // Non-admin role restricting access to audit logs and user roles
            status: 'Active'
          }
        ]);

      if (error) {
        console.error('Supabase insert error:', error);
        setStaffMessage(`Error: ${error.message}`);
      } else {
        setStaffMessage('Success! Staff account created (Username: staff | Password: staff123)');
      }
    } catch (err: any) {
      console.error('Unexpected error:', err);
      setStaffMessage(`Unexpected error: ${err.message || err}`);
    } finally {
      setStaffLoading(false);
    }
  };

  return (
    <div className="bg-white text-black font-sans w-full selection:bg-green-200">
      
      {/* Navigation Bar - Fixed 72px height */}
      <nav className="fixed top-0 w-full h-[72px] bg-[#1da055] text-white flex items-center justify-between px-6 z-50">
        <div className="flex items-center">
          <Image 
            src="/assets/logo.png" 
            alt="Sproutly Logo" 
            width={140} 
            height={36} 
            className="object-contain h-9 w-auto"
          />
        </div>
        
        <div className="hidden md:flex items-center space-x-8 text-sm font-medium">
          <a href="#features" className="hover:opacity-80 transition-opacity">Features</a>
          <a href="#objectives" className="hover:opacity-80 transition-opacity">Objectives</a>
          <a href="#contact" className="hover:opacity-80 transition-opacity">Contact</a>
          <Link href="/login" className="bg-black text-white px-5 py-2 rounded-full hover:bg-gray-800 transition-colors">
            Login
          </Link>
        </div>
      </nav>

      {/* Main Content */}
      <main className="w-full">
        
        {/* SECTION 1: Hero */}
        <section className="min-h-screen pt-[90px] pb-12 px-6 md:px-16 flex flex-col">
          <div className="max-w-6xl w-full mx-auto my-auto grid grid-cols-1 md:grid-cols-2 gap-12 items-center">
            <div className="space-y-6">
              <h1 className="text-5xl md:text-6xl font-extrabold leading-tight tracking-tight">
                Watch every <br /> seedling grow.
              </h1>
              <p className="text-gray-600 text-lg leading-relaxed max-w-md">
                Track soil moisture, temperature, humidity and light for your seedlings in real time, from any phone or computer. Spot problems early and keep every plant healthy.
              </p>
              
              <div className="space-y-3 pt-2">
                <div className="flex flex-col sm:flex-row gap-4">
                  <Link href="/login" className="bg-black text-white px-8 py-3 rounded-full text-center font-medium hover:bg-gray-800 transition-colors">
                    Login to dashboard
                  </Link>
                  <Link href="/register" className="bg-white border-2 border-gray-300 text-black px-8 py-3 rounded-full text-center font-medium hover:border-black transition-colors">
                    Create account
                  </Link>
                </div>
                
                {/* Account Creator Trigger Buttons 
                <div className="pt-2 flex flex-col gap-2">
                  <div>
                    <button 
                      onClick={handleCreateAdmin} 
                      disabled={loading}
                      className="text-xs font-semibold bg-green-100 text-green-800 hover:bg-green-200 px-4 py-2 rounded-lg transition-colors border border-green-300 shadow-xs cursor-pointer"
                    >
                      {loading ? 'Creating Admin...' : '⚡ Seed Default Admin Account (admin / admin123)'}
                    </button>
                    {message && (
                      <p className={`text-xs mt-1 font-medium ${message.includes('Success') || message.includes('already exists') ? 'text-green-600' : 'text-red-500'}`}>
                        {message}
                      </p>
                    )}
                  </div>

                  <div>
                    <button 
                      onClick={handleCreateStaff} 
                      disabled={staffLoading}
                      className="text-xs font-semibold bg-blue-100 text-blue-800 hover:bg-blue-200 px-4 py-2 rounded-lg transition-colors border border-blue-300 shadow-xs cursor-pointer"
                    >
                      {staffLoading ? 'Creating Staff...' : '⚡ Seed Default Staff Account (staff / staff123)'}
                    </button>
                    {staffMessage && (
                      <p className={`text-xs mt-1 font-medium ${staffMessage.includes('Success') || staffMessage.includes('already exists') ? 'text-green-600' : 'text-red-500'}`}>
                        {staffMessage}
                      </p>
                    )}
                  </div>
                </div>*/}

              </div>

            </div>
            
            <div className="w-full flex justify-center drop-shadow-2xl">
              <Image 
                src="/assets/layer1.png" 
                alt="Seedling Graphic" 
                width={600}
                height={600}
                className="w-full max-w-[500px] h-auto object-contain"
                priority
              />
            </div>
          </div>
        </section>

        {/* SECTION 2: Features */}
        <section id="features" className="min-h-screen pt-[90px] pb-12 px-6 md:px-16 flex flex-col">
          <div className="max-w-6xl w-full mx-auto my-auto space-y-12">
            <div className="space-y-4">
              <h2 className="text-4xl md:text-5xl font-extrabold tracking-tight">Everything about your seedlings, in one place</h2>
              <p className="text-gray-600 max-w-2xl text-lg">
                Two views that show what is happening now and how your plants have grown.
              </p>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-8">
              <div className="space-y-4">
                <Image 
                  src="/assets/layer2.png" 
                  alt="Live sensor readings" 
                  width={600}
                  height={400}
                  className="w-full h-auto object-contain drop-shadow-md rounded-2xl"
                />
                <h3 className="text-2xl font-bold pt-2">Live sensor readings</h3>
                <p className="text-gray-600">See soil moisture, temperature and humidity update every minute, and compare them with the ideal range for each plant.</p>
              </div>
              
              <div className="space-y-4">
                <Image 
                  src="/assets/layer2.1.png" 
                  alt="Watering and growth" 
                  width={600}
                  height={400}
                  className="w-full h-auto object-contain drop-shadow-md rounded-2xl"
                />
                <h3 className="text-2xl font-bold pt-2">Watering and growth</h3>
                <p className="text-gray-600">Know when your seedlings need water and track how tall they grow each week.</p>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 3: Stats */}
        <section className="min-h-screen pt-[90px] pb-12 px-6 md:px-16 bg-gray-50/50 flex flex-col">
          <div className="max-w-6xl w-full mx-auto my-auto grid grid-cols-1 md:grid-cols-3 gap-12 text-center divide-y md:divide-y-0 md:divide-x divide-gray-200">
            <div className="flex flex-col py-8 md:py-0">
              <span className="text-5xl font-extrabold tracking-tight mb-2">24/7</span>
              <span className="text-gray-600 font-medium">Monitoring day and night</span>
            </div>
            <div className="flex flex-col py-8 md:py-0">
              <span className="text-5xl font-extrabold tracking-tight mb-2">1 min</span>
              <span className="text-gray-600 font-medium">Data refresh time</span>
            </div>
            <div className="flex flex-col py-8 md:py-0">
              <span className="text-5xl font-extrabold tracking-tight mb-2">Any device</span>
              <span className="text-gray-600 font-medium">Phones, tablet or computer</span>
            </div>
          </div>
        </section>

        {/* SECTION 4: Objectives */}
        <section id="objectives" className="min-h-screen pt-[90px] pb-12 px-6 md:px-16 flex flex-col">
          <div className="max-w-4xl w-full mx-auto my-auto flex flex-col items-center text-center space-y-12">
            <div className="space-y-4">
              <h2 className="text-4xl md:text-5xl font-extrabold tracking-tight">Our objectives</h2>
              <p className="text-gray-600 max-w-xl mx-auto">
                We built the Seedling Monitoring System to help your young plants grow strong.
              </p>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 w-full text-left">
              <div className="border-2 border-green-100 bg-white p-6 rounded-2xl shadow-sm flex gap-4">
                <svg className="w-6 h-6 text-green-500 flex-shrink-0 mt-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
                <div>
                  <h3 className="font-bold text-lg mb-1">Track growth</h3>
                  <p className="text-gray-600 text-sm">Measure height, leaves and health, and compare them over days and weeks.</p>
                </div>
              </div>
              
              <div className="border-2 border-green-100 bg-white p-6 rounded-2xl shadow-sm flex gap-4">
                <svg className="w-6 h-6 text-green-500 flex-shrink-0 mt-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
                <div>
                  <h3 className="font-bold text-lg mb-1">Find problems early</h3>
                  <p className="text-gray-600 text-sm">Get alerts when soil is too dry or the temperature is too high.</p>
                </div>
              </div>

              <div className="border-2 border-green-100 bg-white p-6 rounded-2xl shadow-sm flex gap-4">
                <svg className="w-6 h-6 text-green-500 flex-shrink-0 mt-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
                <div>
                  <h3 className="font-bold text-lg mb-1">Save water</h3>
                  <p className="text-gray-600 text-sm">Water only when needed, so you use less and plants stay healthy.</p>
                </div>
              </div>

              <div className="border-2 border-green-100 bg-white p-6 rounded-2xl shadow-sm flex gap-4">
                <svg className="w-6 h-6 text-green-500 flex-shrink-0 mt-1" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={3}>
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
                <div>
                  <h3 className="font-bold text-lg mb-1">Raise more survivors</h3>
                  <p className="text-gray-600 text-sm">Keep conditions steady so more seedlings reach transplanting.</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 5: CTA & Footer */}
        <section className="min-h-screen pt-[90px] pb-6 px-6 flex flex-col">
          <div className="flex-1 flex flex-col items-center justify-center w-full text-center space-y-8 my-auto">
            <h2 className="text-4xl md:text-5xl font-extrabold tracking-tight">Ready to check your seedlings?</h2>
            <Link href="/login" className="bg-black text-white px-10 py-3 rounded-full font-medium hover:bg-gray-800 transition-colors">
              Login
            </Link>
          </div>

          <footer className="w-full flex flex-col md:flex-row justify-between items-center text-sm text-gray-500 max-w-6xl mx-auto mt-auto pt-8 border-t border-gray-200">
            <p>© 2026 Seedling Monitoring System. All rights reserved.</p>
            <div className="flex space-x-6 mt-4 md:mt-0">
              <a href="#features" className="hover:text-black">Features</a>
              <a href="#objectives" className="hover:text-black">Objectives</a>
              <a href="#" className="hover:text-black">Back to top</a>
            </div>
          </footer>
        </section>

      </main>
    </div>
  );
}